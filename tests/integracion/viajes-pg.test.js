import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';
import { hashearTokenQr } from '../../src/dominio/viajes/valores.js';

try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m6-';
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
      VIAJES_GRACIA_CANCELACION_MS: '0',
      // Este objeto reemplaza a process.env: lo que no esté acá toma el valor por omisión del
      // esquema, no el del entorno de CI. RATE_LIMIT_LOGIN_MAX por omisión es 5 y cada alta
      // de usuario hace un login, así que a partir del sexto llegaba 429. El limitador se
      // prueba aparte, en tests/integracion/seguridad.test.js.
      RATE_LIMIT_LOGIN_MAX: '200',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M6/PostgreSQL omitidas: ${error.message}`);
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
    await pool.query('DELETE FROM viajes.viajes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM despacho.solicitudes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
    await pool.query('DELETE FROM clientes.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids]).catch(() => {});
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
       VALUES ($1,$2,'Personal M6',$3,$4,'activo',NOW(),NOW())`,
      [id, email, rol, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST', body: { email, nombre: 'Persona M6', contrasena: 'Password123!', rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  // Sin esta comprobación, un login rechazado se manifestaba como "Cannot read properties of
  // undefined (reading 'id')" en la línea siguiente, que no dice nada del motivo real.
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuarioId: login.cuerpo.usuario.id, token: login.cuerpo.tokens.acceso };
}

async function conductorDisponible(adminToken, indice, capacidadPasajeros = 4) {
  const chofer = await crearUsuario('chofer', `chofer${indice}`);
  await peticion(baseUrl, '/conductores/me', { method: 'PUT', token: chofer.token, body: {} });

  const vehiculo = await peticion(baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token,
    body: {
      tipo: 'auto', patente: `V${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
      marca: 'Fiat', modelo: 'Cronos', anio: 2021, capacidadPasajeros,
    },
  });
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

async function viajeAbierto(adminToken, indice, { capacidadPasajeros = 4 } = {}) {
  const pasajero = await crearUsuario('pasajero', `pasajero${indice}`);
  const conductor = await conductorDisponible(adminToken, indice, capacidadPasajeros);

  const solicitud = await peticion(baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  const ofertas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });
  await peticion(baseUrl, `/despacho/ofertas/${ofertas.cuerpo.ofertas[0].id}/respuesta`, {
    method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
  });
  const viaje = await peticion(baseUrl, '/viajes', {
    method: 'POST', token: conductor.token,
    body: { solicitudId: solicitud.cuerpo.solicitud.id },
  });
  assert.equal(viaje.estado, 201, JSON.stringify(viaje.cuerpo));

  return {
    pasajero,
    conductor,
    solicitudId: solicitud.cuerpo.solicitud.id,
    viaje: viaje.cuerpo.viaje,
  };
}

test('M6 PostgreSQL: ciclo completo y persistencia del historial', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin');
  const { pasajero, conductor, solicitudId, viaje } = await viajeAbierto(admin.token, 1);

  await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  const fin = await peticion(baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_300, duracionSegundos: 540 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

  const { rows } = await pool.query(
    'SELECT estado, distancia_recorrida_m, codigo_hash, codigo_emitido FROM viajes.viajes WHERE id = $1',
    [viaje.id],
  );
  assert.equal(rows[0].estado, 'finalizado');
  assert.equal(Number(rows[0].distancia_recorrida_m), 2_300);
  // El código quedó consumido al iniciar, y nunca se guardó en claro.
  assert.equal(rows[0].codigo_hash, null);
  assert.equal(rows[0].codigo_emitido, false);

  const { rows: historial } = await pool.query(
    'SELECT secuencia, tipo FROM viajes.transiciones WHERE viaje_id = $1 ORDER BY secuencia',
    [viaje.id],
  );
  assert.deepEqual(historial.map((fila) => fila.tipo), [
    'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'viaje_iniciado', 'viaje_finalizado',
  ]);
  assert.deepEqual(historial.map((fila) => fila.secuencia), [1, 2, 3, 4, 5]);

  // M6 cierra la solicitud de M5 como `completada`, fuera del índice parcial que retenía
  // al conductor. Se comprueba por la API y contra la base.
  const solicitud = await peticion(baseUrl, `/despacho/solicitudes/${solicitudId}`, {
    token: pasajero.token,
  });
  assert.equal(solicitud.estado, 200, JSON.stringify(solicitud.cuerpo));
  assert.equal(solicitud.cuerpo.solicitud.estado, 'completada');

  const { rows: solicitudFila } = await pool.query(
    `SELECT estado, cerrada_en, motivo_cierre
       FROM despacho.solicitudes WHERE id = $1`, [solicitudId],
  );
  assert.equal(solicitudFila[0].estado, 'completada');
  assert.ok(solicitudFila[0].cerrada_en);
  assert.equal(solicitudFila[0].motivo_cierre, 'Viaje finalizado.');

  const { rows: eventosSolicitud } = await pool.query(
    `SELECT count(*)::int AS total FROM despacho.eventos
      WHERE solicitud_id = $1 AND tipo = 'solicitud_completada'`, [solicitudId],
  );
  assert.equal(eventosSolicitud[0].total, 1);
});

test('M5/M6 PostgreSQL: la cancelación del viaje cierra la solicitud como cancelada',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin-cancelaciones');
    const operador = await crearUsuario('operador', 'operador-cancelaciones');

    const porCliente = await viajeAbierto(admin.token, 'cancelacion-cliente');
    const cancelacionCliente = await peticion(baseUrl,
      `/viajes/${porCliente.viaje.id}/cancelacion-cliente`, {
        method: 'POST', token: porCliente.pasajero.token,
        body: { motivo: 'Conseguí otro transporte' },
      });
    assert.equal(cancelacionCliente.estado, 200, JSON.stringify(cancelacionCliente.cuerpo));
    assert.equal(cancelacionCliente.cuerpo.solicitudReabierta, false);

    const solicitudCliente = await peticion(baseUrl,
      `/despacho/solicitudes/${porCliente.solicitudId}`, {
        token: porCliente.pasajero.token,
      });
    assert.equal(solicitudCliente.cuerpo.solicitud.estado, 'cancelada');
    assert.equal(solicitudCliente.cuerpo.solicitud.motivoCierre, 'Conseguí otro transporte');

    const { rows: filaCliente } = await pool.query(
      `SELECT estado, cerrada_en, motivo_cierre
         FROM despacho.solicitudes WHERE id = $1`, [porCliente.solicitudId],
    );
    assert.equal(filaCliente[0].estado, 'cancelada');
    assert.ok(filaCliente[0].cerrada_en);
    assert.equal(filaCliente[0].motivo_cierre, 'Conseguí otro transporte');

    const { rows: eventosCliente } = await pool.query(
      `SELECT count(*)::int AS total FROM despacho.eventos
        WHERE solicitud_id = $1 AND tipo = 'solicitud_cancelada'`,
      [porCliente.solicitudId],
    );
    assert.equal(eventosCliente[0].total, 1);

    // La otra rama: con el viaje ya en curso, la cancelación de operación también cierra
    // la solicitud, sin reabrirla.
    const porOperador = await viajeAbierto(admin.token, 'cancelacion-operador');
    await peticion(baseUrl, `/viajes/${porOperador.viaje.id}/arribo`, {
      method: 'POST', token: porOperador.conductor.token,
    });
    const codigo = await peticion(baseUrl,
      `/viajes/${porOperador.viaje.id}/codigo-verificacion`, {
        method: 'POST', token: porOperador.pasajero.token,
      });
    await peticion(baseUrl, `/viajes/${porOperador.viaje.id}/inicio`, {
      method: 'POST', token: porOperador.conductor.token,
      body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
    });

    const cancelacionOperador = await peticion(baseUrl,
      `/viajes/${porOperador.viaje.id}/cancelacion-operador`, {
        method: 'POST', token: operador.token, body: { motivo: 'Incidente en la vía' },
      });
    assert.equal(cancelacionOperador.estado, 200, JSON.stringify(cancelacionOperador.cuerpo));
    assert.equal(cancelacionOperador.cuerpo.solicitudReabierta, false);

    const { rows: filaOperador } = await pool.query(
      `SELECT estado, cerrada_en, motivo_cierre
         FROM despacho.solicitudes WHERE id = $1`, [porOperador.solicitudId],
    );
    assert.equal(filaOperador[0].estado, 'cancelada');
    assert.ok(filaOperador[0].cerrada_en);
    assert.equal(filaOperador[0].motivo_cierre, 'Incidente en la vía');
  });

test('M6 PostgreSQL: el código se guarda hasheado y nunca en claro', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin2');
  const { pasajero, viaje } = await viajeAbierto(admin.token, 2);

  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  const enClaro = codigo.cuerpo.codigoVerificacion;

  const { rows } = await pool.query(
    'SELECT codigo_hash FROM viajes.viajes WHERE id = $1', [viaje.id],
  );
  assert.ok(rows[0].codigo_hash);
  assert.equal(rows[0].codigo_hash.length, 64, 'debe ser un SHA-256 hexadecimal');
  assert.notEqual(rows[0].codigo_hash, enClaro);
  assert.ok(!rows[0].codigo_hash.includes(enClaro));
});

test('M6 PostgreSQL: transiciones simultáneas sólo avanzan una vez', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin3');
  const { conductor, viaje } = await viajeAbierto(admin.token, 3);

  // Veinte arribos a la vez: el UPDATE condicional debe dejar pasar uno solo.
  const respuestas = await Promise.all(Array.from({ length: 20 }, () =>
    peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
      method: 'POST', token: conductor.token,
    })));

  assert.equal(respuestas.filter((r) => r.estado === 200).length, 1);
  assert.equal(respuestas.filter((r) => r.estado === 409).length, 19);

  const { rows } = await pool.query(
    "SELECT count(*)::int AS total FROM viajes.transiciones WHERE viaje_id = $1 AND tipo = 'conductor_arribo'",
    [viaje.id],
  );
  assert.equal(rows[0].total, 1, 'un solo arribo en el historial');
});

test('M6 PostgreSQL: un conductor no puede tener dos viajes activos', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin4');
  const primero = await viajeAbierto(admin.token, 4);

  // El índice único parcial es la última línea de defensa, por debajo de M3.
  await assert.rejects(
    () => pool.query(
      `INSERT INTO viajes.viajes (
         id, solicitud_id, cliente_usuario_id, conductor_usuario_id, vehiculo_id,
         origen_latitud, origen_longitud, destino_latitud, destino_longitud,
         estado, distancia_estimada_m, duracion_estimada_s, creado_en, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'asignado', 100, 60, NOW(), NOW())`,
      [
        randomUUID(), randomUUID(), primero.pasajero.usuarioId,
        primero.conductor.usuarioId, primero.conductor.vehiculoId,
        ORIGEN.latitud, ORIGEN.longitud, DESTINO.latitud, DESTINO.longitud,
      ],
    ),
    (error) => error.code === '23505',
  );
});

test('RF-6.7 PostgreSQL: la cancelación del conductor reabre la solicitud', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin5');
  const { conductor, solicitudId, viaje } = await viajeAbierto(admin.token, 5);

  const cancelacion = await peticion(baseUrl, `/viajes/${viaje.id}/cancelacion-conductor`, {
    method: 'POST', token: conductor.token, body: { motivo: 'Problema mecánico grave' },
  });
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));
  assert.equal(cancelacion.cuerpo.solicitudReabierta, true);

  const { rows } = await pool.query(
    'SELECT estado, conductor_usuario_id, vehiculo_id FROM despacho.solicitudes WHERE id = $1',
    [solicitudId],
  );
  assert.equal(rows[0].estado, 'buscando');
  assert.equal(rows[0].conductor_usuario_id, null);
  assert.equal(rows[0].vehiculo_id, null);

  // La migración 008 habilitó este tipo de evento.
  const { rows: eventos } = await pool.query(
    "SELECT count(*)::int AS total FROM despacho.eventos WHERE solicitud_id = $1 AND tipo = 'solicitud_reabierta'",
    [solicitudId],
  );
  assert.equal(eventos[0].total, 1);
});

test('M6 PostgreSQL: el historial del cliente lee los viajes reales', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin6');
  const { pasajero, conductor, viaje } = await viajeAbierto(admin.token, 6);

  await peticion(baseUrl, '/clientes/me', {
    method: 'PUT', token: pasajero.token, body: { telefono: '+54 11 4444-5555' },
  });
  await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  await peticion(baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token, body: { distanciaMetros: 1_900 },
  });

  const historial = await peticion(baseUrl, '/clientes/me/viajes', { token: pasajero.token });
  assert.equal(historial.estado, 200, JSON.stringify(historial.cuerpo));
  assert.equal(historial.cuerpo.viajes.length, 1);
  assert.equal(historial.cuerpo.viajes[0].estado, 'finalizado');

  const calificacion = await peticion(baseUrl, '/clientes/me/calificaciones', {
    method: 'POST', token: pasajero.token,
    body: { viajeId: viaje.id, puntaje: 5, comentario: 'Todo bien' },
  });
  assert.equal(calificacion.estado, 201, JSON.stringify(calificacion.cuerpo));
});

test('Q-4 PostgreSQL: dos acompañantes simultáneos no ocupan el mismo último lugar',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin7');
    const { viaje } = await viajeAbierto(admin.token, 7, { capacidadPasajeros: 2 });

    const primero = await crearUsuario('pasajero', 'vc7a');
    const segundo = await crearUsuario('pasajero', 'vc7b');

    const cuerpo = { origen: ORIGEN, destino: DESTINO };
    const respuestas = await Promise.all([
      peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
        method: 'POST', token: primero.token, body: cuerpo,
      }),
      peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
        method: 'POST', token: segundo.token, body: cuerpo,
      }),
    ]);

    assert.deepEqual(respuestas.map((r) => r.estado).sort(), [201, 409]);
    const rechazada = respuestas.find((r) => r.estado === 409);
    assert.equal(rechazada.cuerpo.error.codigo, 'VIAJE_SIN_CAPACIDAD');

    const { rows } = await pool.query(
      "SELECT count(*)::int AS total FROM viajes.pasajeros WHERE viaje_id = $1 AND estado = 'activo'",
      [viaje.id],
    );
    assert.equal(rows[0].total, 1, 'el bloqueo de la fila evita el doble cupo');
  });

test('Q-5 PostgreSQL: no se incorpora un acompañante con el viaje ya iniciado', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin8');
  const { pasajero, conductor, viaje } = await viajeAbierto(admin.token, 8);

  await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  const inicio = await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200, JSON.stringify(inicio.cuerpo));

  const acompanante = await crearUsuario('pasajero', 'vc8a');
  const intento = await peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST', token: acompanante.token,
    body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(intento.estado, 409, JSON.stringify(intento.cuerpo));
  assert.equal(intento.cuerpo.error.codigo, 'INCORPORACION_NO_PERMITIDA');

  const { rows } = await pool.query(
    'SELECT count(*)::int AS total FROM viajes.pasajeros WHERE viaje_id = $1', [viaje.id],
  );
  assert.equal(rows[0].total, 0);
});

test('VC PostgreSQL: la incorporación persiste capacidad, precio y tarifa de M7', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin9');
  const { viaje } = await viajeAbierto(admin.token, 9, { capacidadPasajeros: 3 });

  const acompanante = await crearUsuario('pasajero', 'vc9a');
  const incorporacion = await peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST', token: acompanante.token,
    body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));
  assert.equal(incorporacion.cuerpo.pasajero.precio.origen, 'tarifas');
  assert.equal(incorporacion.cuerpo.pasajero.precio.reglaReparto, 'partes_iguales');

  const { rows: viajeFila } = await pool.query(
    'SELECT capacidad_pasajeros FROM viajes.viajes WHERE id = $1', [viaje.id],
  );
  assert.equal(viajeFila[0].capacidad_pasajeros, 3);

  const { rows } = await pool.query(
    `SELECT cliente_usuario_id, estado, precio_importe, precio_origen, regla_reparto
       FROM viajes.pasajeros WHERE viaje_id = $1`, [viaje.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cliente_usuario_id, acompanante.usuarioId);
  assert.equal(rows[0].estado, 'activo');
  assert.equal(rows[0].precio_origen, 'tarifas');
  assert.equal(rows[0].regla_reparto, 'partes_iguales');
  assert.ok(Number(rows[0].precio_importe) > 0);

  const listado = await peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    token: acompanante.token,
  });
  assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
  assert.equal(listado.cuerpo.pasajeros.length, 2);
  assert.equal(listado.cuerpo.lugaresDisponibles, 1);
});

test('VC PostgreSQL: al finalizar, el acompañante queda finalizado y libre para otro viaje',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin10');
    const primero = await viajeAbierto(admin.token, 10);
    const acompanante = await crearUsuario('pasajero', 'vc10a');

    const incorporacion = await peticion(baseUrl, `/viajes/${primero.viaje.id}/pasajeros`, {
      method: 'POST', token: acompanante.token,
      body: { origen: ORIGEN, destino: DESTINO },
    });
    assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));

    await peticion(baseUrl, `/viajes/${primero.viaje.id}/arribo`, {
      method: 'POST', token: primero.conductor.token,
    });
    const codigo = await peticion(baseUrl, `/viajes/${primero.viaje.id}/codigo-verificacion`, {
      method: 'POST', token: primero.pasajero.token,
    });
    await peticion(baseUrl, `/viajes/${primero.viaje.id}/inicio`, {
      method: 'POST', token: primero.conductor.token,
      body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
    });
    const fin = await peticion(baseUrl, `/viajes/${primero.viaje.id}/finalizacion`, {
      method: 'POST', token: primero.conductor.token, body: { distanciaMetros: 1_700 },
    });
    assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

    const { rows } = await pool.query(
      'SELECT estado FROM viajes.pasajeros WHERE viaje_id = $1', [primero.viaje.id],
    );
    assert.equal(rows[0].estado, 'finalizado');

    const historial = await peticion(baseUrl, '/clientes/me/viajes', {
      token: acompanante.token,
    });
    assert.equal(historial.estado, 200, JSON.stringify(historial.cuerpo));
    assert.equal(historial.cuerpo.viajes.length, 1);
    assert.equal(historial.cuerpo.viajes[0].id, primero.viaje.id);

    const segundo = await viajeAbierto(admin.token, 11);
    const otraVez = await peticion(baseUrl, `/viajes/${segundo.viaje.id}/pasajeros`, {
      method: 'POST', token: acompanante.token,
      body: { origen: ORIGEN, destino: DESTINO },
    });
    assert.equal(otraVez.estado, 201, JSON.stringify(otraVez.cuerpo));
  });

test('RF-8.3 PostgreSQL: el token QR se guarda hasheado y se consume una sola vez',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin-qr');
    const { pasajero, conductor, viaje } = await viajeAbierto(admin.token, 'qr');

    await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
      method: 'POST', token: conductor.token,
    });

    const emision = await aplicacion.casosViajes.emitirTokenQr({
      actor: { id: pasajero.usuarioId, rol: 'pasajero' },
      viajeId: viaje.id,
    });

    // En la base sólo queda el hash, nunca el token en claro.
    const { rows } = await pool.query(
      `SELECT token_hash, emitido_en, expira_en, consumido_en, creado_por
         FROM viajes.qr_tokens WHERE id = $1`,
      [emision.tokenId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].token_hash.length, 64, 'debe ser un SHA-256 hexadecimal');
    assert.notEqual(rows[0].token_hash, emision.token);
    assert.ok(!rows[0].token_hash.includes(emision.token));
    assert.equal(rows[0].consumido_en, null);
    assert.equal(rows[0].creado_por, pasajero.usuarioId);
    assert.ok(new Date(rows[0].expira_en) > new Date(rows[0].emitido_en));

    // El índice único parcial es la última defensa: con el token emitido todavía vigente,
    // un segundo token vigente del mismo viaje no cabe.
    await assert.rejects(
      () => pool.query(
        `INSERT INTO viajes.qr_tokens
            (id, viaje_id, token_hash, emitido_en, expira_en, consumido_en, creado_por)
         VALUES ($1, $2, $3, NOW(), NOW() + INTERVAL '1 hour', NULL, $4)`,
        [randomUUID(), viaje.id, 'a'.repeat(64), pasajero.usuarioId],
      ),
      (error) => error.code === '23505',
    );

    // El consumo es un UPDATE condicional: la primera gana y la segunda no encuentra fila.
    const hash = hashearTokenQr(emision.token);
    const ahora = new Date();
    assert.equal(await aplicacion.repositorios.viajes.consumirTokenQr({
      viajeId: viaje.id, tokenHash: hash, ahora,
    }), true);
    assert.equal(await aplicacion.repositorios.viajes.consumirTokenQr({
      viajeId: viaje.id, tokenHash: hash, ahora,
    }), false);

    const { rows: consumido } = await pool.query(
      'SELECT consumido_en FROM viajes.qr_tokens WHERE id = $1', [emision.tokenId],
    );
    assert.ok(consumido[0].consumido_en);
  });
