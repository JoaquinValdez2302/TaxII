import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

/**
 * Cierra la brecha de evidencia que quedó abierta al entregar M5: la carrera de asignación
 * estaba demostrada sólo sobre los adaptadores en memoria, cuya atomicidad se apoya en el
 * modelo de un solo hilo de Node.js. Acá se demuestra sobre el `SELECT ... FOR UPDATE` real
 * del ADR 4, con cincuenta conductores distintos aceptando la misma solicitud (Q-1).
 */

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m5-';
const CANTIDAD_CONDUCTORES = 50;
const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DOCUMENTO = { referencia: 'ref-prueba', venceEn: '2090-12-31' };

let pool;
let servidor;
let aplicacion;
let baseUrl;
let disponible = false;

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test', PERSISTENCIA: 'postgres', DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      BCRYPT_COSTO: '4',
      DESPACHO_OFERTAS_SIMULTANEAS: String(CANTIDAD_CONDUCTORES),
      // Imprescindible y fácil de pasar por alto: este objeto reemplaza a process.env, así
      // que las variables que no estén acá toman el valor por omisión del esquema, no el del
      // entorno de CI. RATE_LIMIT_LOGIN_MAX por omisión es 5 y acá se dan de alta cincuenta
      // conductores con un login cada uno, de modo que el sexto recibía 429. El limitador
      // tiene su propia prueba en tests/integracion/seguridad.test.js; acá sólo estorba.
      RATE_LIMIT_LOGIN_MAX: String(CANTIDAD_CONDUCTORES * 4),
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M5/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (!pool) return;

  const { rows } = await pool.query(
    'SELECT id FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`],
  );
  const ids = rows.map((fila) => fila.id);
  if (ids.length) {
    const solicitudes = await pool.query(
      'SELECT id FROM despacho.solicitudes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids],
    );
    const solicitudIds = solicitudes.rows.map((fila) => fila.id);
    if (solicitudIds.length) {
      await pool.query('DELETE FROM viajes.viajes WHERE solicitud_id = ANY($1::uuid[])', [solicitudIds]);
      await pool.query('DELETE FROM despacho.solicitudes WHERE id = ANY($1::uuid[])', [solicitudIds]);
    }
    await pool.query('DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    // Vehículos, documentos, revisiones y calificaciones caen por ON DELETE CASCADE.
    await pool.query('DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])', [ids]);
  }
  await pool.end();
});

async function crearUsuario(rol, etiqueta) {
  const email = `${PREFIJO}${etiqueta}-${randomUUID()}@test.local`;
  if (['administrador', 'operador'].includes(rol)) {
    const id = randomUUID();
    const hash = await aplicacion.hasher.hashear('Password123!');
    await pool.query(
      `INSERT INTO identidad.usuarios (id,email,nombre,rol,hash_contrasena,estado,creado_en,actualizado_en)
       VALUES ($1,$2,'Personal M5',$3,$4,'activo',NOW(),NOW())`,
      [id, email, rol, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST', body: { email, nombre: 'Persona M5', contrasena: 'Password123!', rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200);
  return { usuarioId: login.cuerpo.usuario.id, token: login.cuerpo.tokens.acceso };
}

async function conductorDisponible(adminToken, indice) {
  const chofer = await crearUsuario('chofer', `chofer${indice}`);

  assert.equal((await peticion(baseUrl, '/conductores/me', {
    method: 'PUT', token: chofer.token, body: {},
  })).estado, 200);

  const vehiculo = await peticion(baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token,
    body: {
      tipo: 'auto', patente: `Q${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
      marca: 'Fiat', modelo: 'Cronos', anio: 2021, capacidadPasajeros: 4,
    },
  });
  assert.equal(vehiculo.estado, 201, JSON.stringify(vehiculo.cuerpo));
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  await peticion(baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer.token, body: DOCUMENTO,
  });
  for (const tipo of ['seguro', 'cedula']) {
    await peticion(baseUrl, `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
      method: 'PUT', token: chofer.token, body: DOCUMENTO,
    });
  }

  await peticion(baseUrl, `/conductores/${chofer.usuarioId}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Documentación revisada' },
  });
  await peticion(baseUrl, `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Vehículo revisado' },
  });
  await peticion(baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  await peticion(baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token,
    body: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, exactitudMetros: 5 },
  });

  return { ...chofer, vehiculoId };
}

test(`Q-1 PostgreSQL: ${CANTIDAD_CONDUCTORES} conductores aceptan y gana exactamente uno`,
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin');
    const pasajero = await crearUsuario('pasajero', 'pasajero');

    const conductores = [];
    for (let indice = 0; indice < CANTIDAD_CONDUCTORES; indice += 1) {
      conductores.push(await conductorDisponible(admin.token, indice));
    }

    const solicitud = await peticion(baseUrl, '/despacho/solicitudes', {
      method: 'POST', token: pasajero.token,
      body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
    });
    assert.equal(solicitud.estado, 201, JSON.stringify(solicitud.cuerpo));
    assert.equal(solicitud.cuerpo.ofertasEmitidas, CANTIDAD_CONDUCTORES);
    const solicitudId = solicitud.cuerpo.solicitud.id;

    const ofertas = [];
    for (const conductor of conductores) {
      const suyas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });
      assert.equal(suyas.cuerpo.ofertas.length, 1);
      ofertas.push({ conductor, ofertaId: suyas.cuerpo.ofertas[0].id });
    }

    // La carrera: todas las aceptaciones salen juntas contra la misma fila.
    const respuestas = await Promise.all(ofertas.map(({ conductor, ofertaId }) =>
      peticion(baseUrl, `/despacho/ofertas/${ofertaId}/respuesta`, {
        method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
      })));

    const ganadores = respuestas.filter((respuesta) => respuesta.estado === 200);
    const perdedores = respuestas.filter((respuesta) => respuesta.estado !== 200);

    assert.equal(ganadores.length, 1, 'debe haber exactamente un ganador');
    assert.equal(perdedores.length, CANTIDAD_CONDUCTORES - 1);
    /**
     * Los tres códigos son resultados correctos de la carrera, según dónde caiga el
     * entrelazado de cada perdedor:
     *
     * - OFERTA_NO_VIGENTE: `asignar` pasa las ofertas hermanas a 'descartada' dentro de la
     *   misma transacción que asigna la solicitud, así que quien lee su oferta después de ese
     *   commit corta en la comprobación de vigencia, sin llegar a reservar en M3.
     * - SOLICITUD_NO_DISPONIBLE: leyó su oferta todavía 'ofrecida' y perdió más adelante, en
     *   el corte temprano o en el reclamo atómico, que devuelve null y compensa la reserva.
     * - CONDUCTOR_NO_DISPONIBLE: perdió la reserva en M3.
     *
     * Sobre los adaptadores en memoria el hilo único de Node serializa la carrera y los
     * perdedores caen siempre en SOLICITUD_NO_DISPONIBLE. Con cincuenta conexiones reales el
     * reparto cambia, y ésa es justamente la diferencia que esta prueba existe para exponer:
     * fijar un solo código acá sería afirmar un orden que el motor no garantiza.
     *
     * Lo que no se negocia son las invariantes, y están verificadas contra la base más abajo:
     * un único ganador, una sola oferta aceptada, un solo evento de asignación, un conductor
     * ocupado y ninguno que quede reservado.
     */
    const RECHAZOS_VALIDOS = [
      'OFERTA_NO_VIGENTE', 'SOLICITUD_NO_DISPONIBLE', 'CONDUCTOR_NO_DISPONIBLE',
    ];
    for (const perdedor of perdedores) {
      assert.equal(perdedor.estado, 409, 'el rechazo debe ser 409 y no un error genérico');
      assert.ok(
        RECHAZOS_VALIDOS.includes(perdedor.cuerpo.error.codigo),
        `rechazo inesperado: ${perdedor.cuerpo.error.codigo}`,
      );
      // El contrato exige mensaje en todo cuerpo de error, también bajo concurrencia.
      assert.ok(
        typeof perdedor.cuerpo.error.mensaje === 'string' && perdedor.cuerpo.error.mensaje.length > 0,
        `el rechazo ${perdedor.cuerpo.error.codigo} viajó sin mensaje`,
      );
    }

    // Verificación contra la base, no sólo contra las respuestas HTTP.
    const { rows: filaSolicitud } = await pool.query(
      'SELECT estado, conductor_usuario_id FROM despacho.solicitudes WHERE id = $1',
      [solicitudId],
    );
    assert.equal(filaSolicitud[0].estado, 'asignada');
    assert.equal(
      filaSolicitud[0].conductor_usuario_id,
      ganadores[0].cuerpo.solicitud.conductorUsuarioId,
    );

    const { rows: aceptadas } = await pool.query(
      "SELECT count(*)::int AS total FROM despacho.ofertas WHERE solicitud_id = $1 AND estado = 'aceptada'",
      [solicitudId],
    );
    assert.equal(aceptadas[0].total, 1, 'una sola oferta aceptada');

    const { rows: asignaciones } = await pool.query(
      "SELECT count(*)::int AS total FROM despacho.eventos WHERE solicitud_id = $1 AND tipo = 'solicitud_asignada'",
      [solicitudId],
    );
    assert.equal(asignaciones[0].total, 1);

    // Estados operativos: uno ocupado, el resto de vuelta a disponible.
    const ids = conductores.map((conductor) => conductor.usuarioId);
    const { rows: estados } = await pool.query(
      `SELECT estado_operativo, count(*)::int AS total
         FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])
        GROUP BY estado_operativo`,
      [ids],
    );
    const porEstado = Object.fromEntries(estados.map((f) => [f.estado_operativo, f.total]));
    assert.equal(porEstado.ocupado, 1);
    assert.equal(porEstado.reservado ?? 0, 0, 'ningún conductor puede quedar reservado');
    assert.equal(
      porEstado.disponible ?? 0, CANTIDAD_CONDUCTORES - 1,
      'perder la carrera no debe sacar al conductor de turno',
    );
  });

test('Q-2 PostgreSQL: cancelación concurrente con la aceptación', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin2');
  const pasajero = await crearUsuario('pasajero', 'pasajero2');
  const conductor = await conductorDisponible(admin.token, 900);

  const solicitud = await peticion(baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  const solicitudId = solicitud.cuerpo.solicitud.id;
  const ofertas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });

  const [aceptacion, cancelacion] = await Promise.all([
    peticion(baseUrl, `/despacho/ofertas/${ofertas.cuerpo.ofertas[0].id}/respuesta`, {
      method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
    }),
    peticion(baseUrl, `/despacho/solicitudes/${solicitudId}/cancelacion`, {
      method: 'POST', token: pasajero.token, body: { motivo: 'Cancelación concurrente' },
    }),
  ]);

  const { rows } = await pool.query(
    'SELECT estado, conductor_usuario_id FROM despacho.solicitudes WHERE id = $1', [solicitudId],
  );
  assert.ok(['asignada', 'cancelada'].includes(rows[0].estado));

  if (rows[0].estado === 'asignada') {
    assert.equal(aceptacion.estado, 200);
    assert.equal(cancelacion.estado, 409);
  } else {
    assert.equal(cancelacion.estado, 200);
  }

  // Invariante central: nunca un conductor ocupado sin solicitud asignada.
  const { rows: perfil } = await pool.query(
    'SELECT estado_operativo FROM conductores.perfiles WHERE usuario_id = $1',
    [conductor.usuarioId],
  );
  assert.notEqual(perfil[0].estado_operativo, 'reservado', 'no puede quedar una reserva colgada');
  if (['ocupado'].includes(perfil[0].estado_operativo)) {
    assert.equal(rows[0].estado, 'asignada');
    assert.equal(rows[0].conductor_usuario_id, conductor.usuarioId);
  }
});

test('Q-6 PostgreSQL: dos solicitudes simultáneas del mismo cliente dejan una sola activa',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const pasajero = await crearUsuario('pasajero', 'pasajero3');
    const cuerpo = { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 };

    const respuestas = await Promise.all([
      peticion(baseUrl, '/despacho/solicitudes', {
        method: 'POST', token: pasajero.token, body: cuerpo,
      }),
      peticion(baseUrl, '/despacho/solicitudes', {
        method: 'POST', token: pasajero.token, body: cuerpo,
      }),
    ]);

    const creadas = respuestas.filter((respuesta) => respuesta.estado === 201);
    assert.equal(creadas.length, 1, 'el índice único parcial debe impedir la segunda');
    const rechazada = respuestas.find((respuesta) => respuesta.estado !== 201);
    assert.equal(rechazada.estado, 409);
    assert.equal(rechazada.cuerpo.error.codigo, 'SOLICITUD_ACTIVA');

    const { rows } = await pool.query(
      `SELECT count(*)::int AS total FROM despacho.solicitudes
        WHERE cliente_usuario_id = $1 AND estado IN ('buscando', 'asignada')`,
      [pasajero.usuarioId],
    );
    assert.equal(rows[0].total, 1);
  });
