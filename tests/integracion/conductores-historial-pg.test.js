import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-conductores-historial-';
const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DOCUMENTO = { referencia: 'ref-prueba', venceEn: '2090-12-31' };

let pool;
let servidor;
let aplicacion;
let baseUrl;
let disponible = false;

async function limpiar() {
  const { rows } = await pool.query(
    'SELECT id FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`],
  );
  const ids = rows.map((fila) => fila.id);
  if (!ids.length) return;

  const { rows: viajes } = await pool.query(
    `SELECT id FROM viajes.viajes
      WHERE cliente_usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])
     UNION
     SELECT viaje_id AS id FROM viajes.pasajeros WHERE cliente_usuario_id = ANY($1::uuid[])`,
    [ids],
  );
  const viajeIds = viajes.map((fila) => fila.id);
  if (viajeIds.length) {
    await pool.query('DELETE FROM viajes.transiciones WHERE viaje_id = ANY($1::uuid[])', [viajeIds]);
    await pool.query('DELETE FROM viajes.pasajeros WHERE viaje_id = ANY($1::uuid[])', [viajeIds]);
    await pool.query('DELETE FROM viajes.viajes WHERE id = ANY($1::uuid[])', [viajeIds]);
  }

  await pool.query('DELETE FROM despacho.solicitudes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids])
    .catch(() => {});
  await pool.query('DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])', [ids])
    .catch(() => {});
  await pool.query('DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])', [ids])
    .catch(() => {});
  await pool.query('DELETE FROM clientes.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids])
    .catch(() => {});
  await pool.query('DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids])
    .catch(() => {});
  await pool.query('DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])', [ids]);
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test', PERSISTENCIA: 'postgres', DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      BCRYPT_COSTO: '4',
      VIAJES_GRACIA_CANCELACION_MS: '0',
      RATE_LIMIT_LOGIN_MAX: '200',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    await limpiar();
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas del historial del conductor con PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    await limpiar().catch(() => {});
    await pool.end();
  }
});

async function crearUsuario(rol, etiqueta) {
  const email = `${PREFIJO}${etiqueta}-${randomUUID()}@test.local`;
  if (['administrador', 'operador'].includes(rol)) {
    const id = randomUUID();
    const hash = await aplicacion.hasher.hashear('Password123!');
    await pool.query(
      `INSERT INTO identidad.usuarios (id,email,nombre,rol,hash_contrasena,estado,creado_en,actualizado_en)
       VALUES ($1,$2,'Personal de prueba',$3,$4,'activo',NOW(),NOW())`,
      [id, email, rol, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST', body: { email, nombre: 'Persona de prueba', contrasena: 'Password123!', rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuarioId: login.cuerpo.usuario.id, token: login.cuerpo.tokens.acceso };
}

async function conductorDisponible(adminToken, indice) {
  const chofer = await crearUsuario('chofer', `chofer${indice}`);
  assert.equal((await peticion(baseUrl, '/conductores/me', {
    method: 'PUT', token: chofer.token, body: { telefono: '+54 11 5555-1234' },
  })).estado, 200);

  const vehiculo = await peticion(baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token,
    body: {
      tipo: 'auto',
      patente: `H${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
      marca: 'Fiat', modelo: 'Cronos', anio: 2021, capacidadPasajeros: 4,
    },
  });
  assert.equal(vehiculo.estado, 201, JSON.stringify(vehiculo.cuerpo));
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  assert.equal((await peticion(baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer.token, body: DOCUMENTO,
  })).estado, 200);
  for (const tipo of ['seguro', 'cedula']) {
    assert.equal((await peticion(baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT', token: chofer.token, body: DOCUMENTO,
      })).estado, 200);
  }
  for (const [ruta, cuerpo] of [
    [`/conductores/${chofer.usuarioId}/habilitacion`,
      { estado: 'habilitado', motivo: 'Documentación revisada' }],
    [`/conductores/vehiculos/${vehiculoId}/habilitacion`,
      { estado: 'habilitado', motivo: 'Vehículo revisado' }],
  ]) {
    assert.equal((await peticion(baseUrl, ruta, {
      method: 'PATCH', token: adminToken, body: cuerpo,
    })).estado, 200);
  }
  assert.equal((await peticion(baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  })).estado, 200);
  assert.equal((await peticion(baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token,
    body: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, exactitudMetros: 5 },
  })).estado, 200);

  return { ...chofer, vehiculoId };
}

async function volverADisponible(conductor) {
  const respuesta = await peticion(baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: conductor.token,
    body: { conectado: true, disponible: true, vehiculoId: conductor.vehiculoId },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
}

async function abrirViaje(conductor, etiqueta) {
  const pasajero = await crearUsuario('pasajero', etiqueta);

  const solicitud = await peticion(baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  assert.equal(solicitud.estado, 201, JSON.stringify(solicitud.cuerpo));
  const solicitudId = solicitud.cuerpo.solicitud.id;

  const ofertas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });
  const oferta = ofertas.cuerpo.ofertas.find((candidata) => candidata.solicitudId === solicitudId);
  assert.ok(oferta, `el conductor debe recibir una oferta para ${etiqueta}`);
  const aceptacion = await peticion(baseUrl, `/despacho/ofertas/${oferta.id}/respuesta`, {
    method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
  });
  assert.equal(aceptacion.estado, 200, JSON.stringify(aceptacion.cuerpo));

  const viaje = await peticion(baseUrl, '/viajes', {
    method: 'POST', token: conductor.token,
    body: { solicitudId },
  });
  assert.equal(viaje.estado, 201, JSON.stringify(viaje.cuerpo));

  return { pasajero, conductor, solicitudId, viaje: viaje.cuerpo.viaje };
}

async function iniciar({ pasajero, conductor, viaje }) {
  assert.equal((await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  })).estado, 200);
  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  assert.equal(codigo.estado, 201, JSON.stringify(codigo.cuerpo));
  const inicio = await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200, JSON.stringify(inicio.cuerpo));
}

async function finalizar({ conductor, viaje }) {
  const fin = await peticion(baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2400, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));
}

async function viajeFinalizado(conductor, etiqueta) {
  const abierto = await abrirViaje(conductor, etiqueta);
  await iniciar(abierto);
  await finalizar(abierto);

  /**
   * M5 conserva la solicitud en `asignada` después de que el viaje termina, y el índice
   * único `despacho_conductor_asignado_idx` impide asignar otra solicitud al mismo
   * conductor. Para poder encadenar un segundo viaje real se cierra la solicitud anterior
   * con el endpoint de cancelación; el viaje ya está `finalizado` y no cambia de estado.
   * Es una limitación del modelo actual de M5, no del historial de M3.
   */
  const cierre = await peticion(baseUrl,
    `/despacho/solicitudes/${abierto.solicitudId}/cancelacion`, {
      method: 'POST', token: abierto.pasajero.token,
      body: { motivo: 'Cierre de la solicitud ya completada' },
    });
  assert.equal(cierre.estado, 200, JSON.stringify(cierre.cuerpo));

  await volverADisponible(conductor);
  return abierto;
}

function listar(consulta, token) {
  return peticion(baseUrl, `/conductores/me/viajes${consulta}`, { token });
}

test('M3 PostgreSQL: el historial del chofer ordena, pagina y aísla por conductor',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const admin = await crearUsuario('administrador', 'admin');
    const operador = await crearUsuario('operador', 'operador');

    // Un conductor no puede tener dos viajes activos: cada viaje se finaliza antes del
    // siguiente y el conductor vuelve a anunciarse, igual que en la operación real.
    const conductorUno = await conductorDisponible(admin.token, 1);
    const uno = await viajeFinalizado(conductorUno, 'pasajero-uno');
    const dos = await viajeFinalizado(conductorUno, 'pasajero-dos');
    const tres = await viajeFinalizado(conductorUno, 'pasajero-tres');

    const conductorDos = await conductorDisponible(admin.token, 2);
    const ajeno = await abrirViaje(conductorDos, 'pasajero-cuatro');
    // Se emite el código y no se inicia: queda un hash en la base que el historial no debe
    // arrastrar, y el viaje del otro conductor permanece activo para probar el aislamiento.
    const emision = await peticion(baseUrl,
      `/viajes/${ajeno.viaje.id}/codigo-verificacion`, {
        method: 'POST', token: ajeno.pasajero.token,
      });
    assert.equal(emision.estado, 201, JSON.stringify(emision.cuerpo));

    // Orden determinista: dos viajes empatan en fecha para ejercitar el desempate por id.
    const fechas = new Map([
      [uno.viaje.id, '2026-02-01T10:00:00.000Z'],
      [dos.viaje.id, '2026-02-01T10:00:00.000Z'],
      [tres.viaje.id, '2026-03-01T10:00:00.000Z'],
      [ajeno.viaje.id, '2026-04-01T10:00:00.000Z'],
    ]);
    for (const [id, creadoEn] of fechas) {
      await pool.query('UPDATE viajes.viajes SET creado_en = $2 WHERE id = $1', [id, creadoEn]);
    }

    const empate = [uno.viaje.id, dos.viaje.id].sort().reverse();
    const esperados = [tres.viaje.id, empate[0], empate[1]];

    const completo = await listar('?limite=100', conductorUno.token);
    assert.equal(completo.estado, 200, JSON.stringify(completo.cuerpo));
    assert.deepEqual(Object.keys(completo.cuerpo).sort(), ['siguienteCursor', 'viajes']);
    assert.equal(completo.cuerpo.total, undefined);
    assert.deepEqual(completo.cuerpo.viajes.map((viaje) => viaje.id), esperados);
    assert.equal(
      completo.cuerpo.viajes.every((viaje) => viaje.conductorId === conductorUno.usuarioId),
      true,
    );
    assert.equal(
      completo.cuerpo.viajes.some((viaje) => viaje.id === ajeno.viaje.id),
      false,
      'el viaje del otro conductor no debe aparecer',
    );

    const ajenos = await listar('', conductorDos.token);
    assert.equal(ajenos.estado, 200, JSON.stringify(ajenos.cuerpo));
    assert.deepEqual(ajenos.cuerpo.viajes.map((viaje) => viaje.id), [ajeno.viaje.id]);

    const primera = await listar('?limite=1', conductorUno.token);
    assert.equal(primera.cuerpo.siguienteCursor, '1');
    assert.deepEqual(primera.cuerpo.viajes.map((viaje) => viaje.id), [esperados[0]]);

    const segunda = await listar(
      `?limite=1&cursor=${primera.cuerpo.siguienteCursor}`, conductorUno.token,
    );
    assert.equal(segunda.cuerpo.siguienteCursor, '2');
    assert.deepEqual(segunda.cuerpo.viajes.map((viaje) => viaje.id), [esperados[1]]);

    const tercera = await listar(
      `?limite=1&cursor=${segunda.cuerpo.siguienteCursor}`, conductorUno.token,
    );
    assert.equal(tercera.cuerpo.siguienteCursor, null);
    assert.deepEqual(tercera.cuerpo.viajes.map((viaje) => viaje.id), [esperados[2]]);

    const fueraDeRango = await listar('?cursor=100', conductorUno.token);
    assert.equal(fueraDeRango.estado, 200);
    assert.deepEqual(fueraDeRango.cuerpo, { viajes: [], siguienteCursor: null });

    for (const [consulta, codigo] of [
      ['?cursor=no-es-un-numero', 'CURSOR_INVALIDO'],
      ['?cursor=-1', 'CURSOR_INVALIDO'],
      ['?limite=0', 'LIMITE_INVALIDO'],
      ['?limite=101', 'LIMITE_INVALIDO'],
      ['?desconocido=1', 'DATOS_INVALIDOS'],
    ]) {
      const rechazada = await listar(consulta, conductorUno.token);
      assert.equal(rechazada.estado, 400, `consulta ${consulta}`);
      assert.equal(rechazada.cuerpo.error.codigo, codigo, `consulta ${consulta}`);
      assert.equal(rechazada.cuerpo.viajes, undefined, `consulta ${consulta}`);
    }

    const rolAjeno = await listar('', operador.token);
    assert.equal(rolAjeno.estado, 403);
    assert.equal(rolAjeno.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

    const [item] = completo.cuerpo.viajes;
    assert.deepEqual(Object.keys(item).sort(), [
      'capacidadPasajeros', 'conductorId', 'creadoEn', 'destino', 'estado', 'estimacion',
      'finalizadoEn', 'id', 'origen', 'recorrido', 'usuarioId',
    ]);
    assert.equal(item.estado, 'finalizado');
    assert.equal(item.capacidadPasajeros, 4);

    const serializado = JSON.stringify(completo.cuerpo);
    for (const prohibido of [
      'codigoHash', 'codigo_hash', 'hashContrasena', 'contrasena', 'refresh',
      '@test.local', 'Persona de prueba', '+54 11',
    ]) {
      assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
    }
  });
