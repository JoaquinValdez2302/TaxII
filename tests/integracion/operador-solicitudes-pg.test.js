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
const PREFIJO = 'pg-operador-solicitudes-';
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

  const { rows: solicitudes } = await pool.query(
    `SELECT id FROM despacho.solicitudes WHERE cliente_usuario_id = ANY($1::uuid[])`,
    [ids],
  );
  const solicitudIds = solicitudes.map((fila) => fila.id);

  const { rows: viajes } = await pool.query(
    `SELECT id FROM viajes.viajes
      WHERE cliente_usuario_id = ANY($1::uuid[])
         OR conductor_usuario_id = ANY($1::uuid[])
         OR solicitud_id = ANY($2::uuid[])`,
    [ids, solicitudIds],
  );
  const viajeIds = viajes.map((fila) => fila.id);
  if (viajeIds.length) {
    await pool.query('DELETE FROM viajes.transiciones WHERE viaje_id = ANY($1::uuid[])', [viajeIds]);
    await pool.query('DELETE FROM viajes.pasajeros WHERE viaje_id = ANY($1::uuid[])', [viajeIds]);
    await pool.query('DELETE FROM viajes.viajes WHERE id = ANY($1::uuid[])', [viajeIds]);
  }

  if (solicitudIds.length) {
    await pool.query('DELETE FROM despacho.eventos WHERE solicitud_id = ANY($1::uuid[])',
      [solicitudIds]);
    await pool.query('DELETE FROM despacho.ofertas WHERE solicitud_id = ANY($1::uuid[])',
      [solicitudIds]);
    await pool.query('DELETE FROM despacho.solicitudes WHERE id = ANY($1::uuid[])',
      [solicitudIds]);
  }

  await pool.query(
    'DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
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
      RATE_LIMIT_LOGIN_MAX: '200',
      VIAJES_GRACIA_CANCELACION_MS: '0',
      /**
       * Finalizar o cancelar un viaje devuelve al conductor a `disponible`, así que los
       * conductores de los casos anteriores siguen en el radio. Todos se reportan en el mismo
       * punto y una ronda de ofertas está acotada a `DESPACHO_OFERTAS_SIMULTANEAS` —tres por
       * omisión—, con lo cual el conductor recién creado quedaba afuera y no recibía la oferta
       * que el caso espera. Lo que se prueba acá es el viaje, no el tamaño de la ronda.
       */
      DESPACHO_OFERTAS_SIMULTANEAS: '50',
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
    console.error(`Pruebas de /operador/solicitudes con PostgreSQL omitidas: ${error.message}`);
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
       VALUES ($1,$2,'Personal de operación',$3,$4,'activo',NOW(),NOW())`,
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
      patente: `S${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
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

async function crearSolicitud(pasajero) {
  const respuesta = await peticion(baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.solicitud;
}

async function aceptar(conductor, solicitudId) {
  const ofertas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });
  const oferta = ofertas.cuerpo.ofertas.find((candidata) => candidata.solicitudId === solicitudId);
  assert.ok(oferta, `el conductor debe recibir una oferta para ${solicitudId}`);
  const respuesta = await peticion(baseUrl, `/despacho/ofertas/${oferta.id}/respuesta`, {
    method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.solicitud;
}

async function abrirViaje(pasajero, conductor, solicitudId) {
  const respuesta = await peticion(baseUrl, '/viajes', {
    method: 'POST', token: conductor.token, body: { solicitudId },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.viaje;
}

async function iniciarViaje(pasajero, conductor, viaje) {
  assert.equal((await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  })).estado, 200);
  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  assert.equal(codigo.estado, 201, JSON.stringify(codigo.cuerpo));
  assert.equal((await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  })).estado, 200);
}

async function finalizarViaje(conductor, viaje) {
  const respuesta = await peticion(baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2400, duracionSegundos: 600 },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
}

async function listar(ruta, token) {
  return peticion(baseUrl, `/operador/solicitudes${ruta}`, { token });
}

test('M5 PostgreSQL: la cola de solicitudes filtra, ordena, pagina y cuenta', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin');
  const operador = await crearUsuario('operador', 'operador');
  const pasajeroA = await crearUsuario('pasajero', 'pasajero-a');
  const pasajeroC = await crearUsuario('pasajero', 'pasajero-c');
  const pasajeroD = await crearUsuario('pasajero', 'pasajero-d');

  // S_A1: completa su ciclo con M6, de modo que la solicitud queda `completada`.
  const conductorUno = await conductorDisponible(admin.token, 1);
  const solicitudA1 = await crearSolicitud(pasajeroA);
  await aceptar(conductorUno, solicitudA1.id);
  const viaje = await abrirViaje(pasajeroA, conductorUno, solicitudA1.id);
  await iniciarViaje(pasajeroA, conductorUno, viaje);
  await finalizarViaje(conductorUno, viaje);

  // S_A2: asignada y cancelada desde operación, sin abrir viaje.
  const conductorDos = await conductorDisponible(admin.token, 2);
  const solicitudA2 = await crearSolicitud(pasajeroA);
  await aceptar(conductorDos, solicitudA2.id);
  const cancelacion = await peticion(baseUrl,
    `/despacho/solicitudes/${solicitudA2.id}/cancelacion`, {
      method: 'POST', token: operador.token, body: { motivo: 'Cancelada en operación' },
    });
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));

  // S_A3: queda asignada y sin viaje, para el filtro `activas`.
  const conductorTres = await conductorDisponible(admin.token, 3);
  const solicitudA3 = await crearSolicitud(pasajeroA);
  await aceptar(conductorTres, solicitudA3.id);

  // S_C: sin conductores disponibles; la ventana se agota y la cierra la tarea de M5.
  const solicitudC = await crearSolicitud(pasajeroC);
  await pool.query(
    `UPDATE despacho.solicitudes
        SET busca_hasta = NOW() - interval '1 second', actualizado_en = NOW()
      WHERE id = $1`,
    [solicitudC.id],
  );
  const resumen = await aplicacion.casosDespacho.procesarVencimientos();
  assert.ok(resumen.busquedasCerradas >= 1, 'la búsqueda agotada debe cerrarse');

  // S_D: sigue `buscando` con una oferta vigente; después se fuerza su vencimiento.
  await conductorDisponible(admin.token, 4);
  const solicitudD = await crearSolicitud(pasajeroD);

  // Orden estable: las tres solicitudes de A comparten creado_en y desempatan por id ASC.
  const fecha = '2026-02-01T10:00:00.000Z';
  await pool.query(
    `UPDATE despacho.solicitudes
        SET creado_en = $2, actualizado_en = $2
      WHERE id = ANY($1::uuid[])`,
    [[solicitudA1.id, solicitudA2.id, solicitudA3.id], fecha],
  );
  const esperadasA = [solicitudA1.id, solicitudA2.id, solicitudA3.id].sort();

  const todasA = await listar(`?estado=todas&clienteUsuarioId=${pasajeroA.usuarioId}`, operador.token);
  assert.equal(todasA.estado, 200, JSON.stringify(todasA.cuerpo));
  assert.equal(todasA.cuerpo.total, 3);
  assert.deepEqual(todasA.cuerpo.solicitudes.map((solicitud) => solicitud.id), esperadasA);
  assert.deepEqual(
    todasA.cuerpo.solicitudes.map((solicitud) => solicitud.creadoEn),
    [fecha, fecha, fecha],
  );

  const completada = todasA.cuerpo.solicitudes
    .find((solicitud) => solicitud.id === solicitudA1.id);
  assert.equal(completada.estado, 'completada');
  assert.ok(completada.ofertasEmitidas >= 1);
  assert.equal(completada.ofertasVigentes, 0);

  const cancelada = todasA.cuerpo.solicitudes
    .find((solicitud) => solicitud.id === solicitudA2.id);
  assert.equal(cancelada.estado, 'cancelada');
  assert.ok(cancelada.ofertasEmitidas >= 1);
  assert.equal(cancelada.ofertasVigentes, 0);

  const asignada = todasA.cuerpo.solicitudes
    .find((solicitud) => solicitud.id === solicitudA3.id);
  assert.equal(asignada.estado, 'asignada');
  assert.equal(asignada.conductorUsuarioId, conductorTres.usuarioId);

  const activasA = await listar(`?estado=activas&clienteUsuarioId=${pasajeroA.usuarioId}`, operador.token);
  assert.equal(activasA.cuerpo.total, 1);
  assert.deepEqual(activasA.cuerpo.solicitudes.map((solicitud) => solicitud.id), [solicitudA3.id]);

  const buscandoA = await listar(`?estado=buscando&clienteUsuarioId=${pasajeroA.usuarioId}`, operador.token);
  assert.equal(buscandoA.cuerpo.total, 0);

  const canceladasA = await listar(`?estado=cancelada&clienteUsuarioId=${pasajeroA.usuarioId}`, operador.token);
  assert.equal(canceladasA.cuerpo.total, 1);
  assert.deepEqual(canceladasA.cuerpo.solicitudes.map((solicitud) => solicitud.id), [solicitudA2.id]);

  const sinConductoresC = await listar(
    `?estado=sin_conductores&clienteUsuarioId=${pasajeroC.usuarioId}`, operador.token,
  );
  assert.equal(sinConductoresC.cuerpo.total, 1);
  assert.equal(sinConductoresC.cuerpo.solicitudes[0].id, solicitudC.id);
  assert.equal(sinConductoresC.cuerpo.solicitudes[0].estado, 'sin_conductores');

  // `activas` también incluye `buscando`: S_D sigue abierta con su oferta vigente.
  const buscandoD = await listar(`?estado=buscando&clienteUsuarioId=${pasajeroD.usuarioId}`, operador.token);
  assert.equal(buscandoD.cuerpo.total, 1);
  assert.equal(buscandoD.cuerpo.solicitudes[0].id, solicitudD.id);
  assert.ok(buscandoD.cuerpo.solicitudes[0].ofertasEmitidas >= 1);
  assert.ok(buscandoD.cuerpo.solicitudes[0].ofertasVigentes >= 1);

  const activasD = await listar(`?estado=activas&clienteUsuarioId=${pasajeroD.usuarioId}`, operador.token);
  assert.equal(activasD.cuerpo.total, 1);
  assert.equal(activasD.cuerpo.solicitudes[0].id, solicitudD.id);

  // El conteo de vigentes no confía en la tarea de vencimientos: se vence la oferta con SQL.
  await pool.query(
    `UPDATE despacho.ofertas SET vence_en = NOW() - interval '1 minute' WHERE solicitud_id = $1`,
    [solicitudD.id],
  );
  const vencidaD = await listar(`?clienteUsuarioId=${pasajeroD.usuarioId}`, operador.token);
  assert.equal(vencidaD.cuerpo.total, 1);
  assert.equal(
    vencidaD.cuerpo.solicitudes[0].ofertasEmitidas,
    buscandoD.cuerpo.solicitudes[0].ofertasEmitidas,
    'una oferta vencida sigue contando como emitida',
  );
  assert.equal(vencidaD.cuerpo.solicitudes[0].ofertasVigentes, 0);

  // Paginación y cursor sobre el mismo conjunto: una fila por página en orden de id.
  const vistos = [];
  const cursores = [];
  let cursor = null;
  let pagina = 0;
  do {
    const consulta = `?estado=todas&clienteUsuarioId=${pasajeroA.usuarioId}&limite=1`
      + `${cursor ? `&cursor=${cursor}` : ''}`;
    const respuesta = await listar(consulta, operador.token);
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
    assert.equal(respuesta.cuerpo.total, 3);
    assert.equal(respuesta.cuerpo.solicitudes.length, 1);
    vistos.push(respuesta.cuerpo.solicitudes[0].id);
    cursores.push(respuesta.cuerpo.siguienteCursor);
    cursor = respuesta.cuerpo.siguienteCursor;
    pagina += 1;
  } while (cursor && pagina < 10);

  assert.deepEqual(cursores, ['1', '2', null]);
  assert.deepEqual(vistos, esperadasA);

  // Un cursor más allá del final no usa count(*) OVER (): informa el total real.
  const fueraDeRango = await listar(
    `?estado=todas&clienteUsuarioId=${pasajeroA.usuarioId}&cursor=100`, operador.token,
  );
  assert.deepEqual(fueraDeRango.cuerpo.solicitudes, []);
  assert.equal(fueraDeRango.cuerpo.total, 3);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);

  const sinPersonal = await listar('?estado=todas', pasajeroA.token);
  assert.equal(sinPersonal.estado, 403);
  assert.equal(sinPersonal.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  for (const [consulta, codigo] of [
    ['?estado=completada', 'DATOS_INVALIDOS'],
    ['?estado=volando', 'DATOS_INVALIDOS'],
    ['?desconocido=1', 'DATOS_INVALIDOS'],
    ['?cursor=no-es-un-numero', 'CURSOR_INVALIDO'],
    ['?limite=101', 'LIMITE_INVALIDO'],
  ]) {
    const rechazada = await listar(consulta, operador.token);
    assert.equal(rechazada.estado, 400, `consulta ${consulta}`);
    assert.equal(rechazada.cuerpo.error.codigo, codigo, `consulta ${consulta}`);
  }

  const serializado = JSON.stringify(todasA.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'tokens', '@test.local', '+54 11',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
