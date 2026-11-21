import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-ordenes-http-';
const CONTRASENA = 'Password123!';
const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DOCUMENTO = { referencia: 'ref-prueba-m7-ordenes', venceEn: '2090-12-31' };

let pool;
let servidor;
let aplicacion;
let baseUrl;
let disponible = false;

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test',
      PERSISTENCIA: 'postgres',
      DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      BCRYPT_COSTO: '4',
      // Cada alta de usuario hace login; el límite por omisión es 5 y la prueba crea más.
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
    console.error(`Pruebas HTTP de órdenes M7 con PostgreSQL omitidas: ${error.message}`);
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
    // M7 primero: operaciones -> órdenes -> medios de pago, para no dejar filas huérfanas.
    await pool.query(
      `DELETE FROM tarifas.operaciones
        WHERE orden_id IN (
          SELECT id FROM tarifas.ordenes
           WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])
        )`,
      [ids],
    ).catch(() => {});
    await pool.query(
      `DELETE FROM tarifas.ordenes
        WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])`,
      [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM tarifas.metodos_pago WHERE usuario_id = ANY($1::uuid[])', [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM viajes.viajes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM despacho.solicitudes WHERE cliente_usuario_id = ANY($1::uuid[])', [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])',
      [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])',
      [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM clientes.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids],
    ).catch(() => {});
    await pool.query('DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])', [ids]);
  }
  await pool.end();
});

async function crearUsuario(rol, etiqueta) {
  const email = `${PREFIJO}${etiqueta}-${randomUUID()}@test.local`;
  if (['administrador', 'operador'].includes(rol)) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO identidad.usuarios
         (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
       VALUES ($1, $2, 'Personal M7', $3, $4, 'activo', NOW(), NOW())`,
      [id, email, rol, await aplicacion.hasher.hashear(CONTRASENA)],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST',
      body: { email, nombre: 'Persona M7', contrasena: CONTRASENA, rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: CONTRASENA },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso, email };
}

async function conductorDisponible(adminToken, etiqueta) {
  const chofer = await crearUsuario('chofer', etiqueta);
  await peticion(baseUrl, '/conductores/me', { method: 'PUT', token: chofer.token, body: {} });

  const vehiculo = await peticion(baseUrl, '/conductores/me/vehiculos', {
    method: 'POST',
    token: chofer.token,
    body: {
      tipo: 'auto',
      patente: `M7${randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase()}`,
      marca: 'Fiat',
      modelo: 'Cronos',
      anio: 2021,
      capacidadPasajeros: 4,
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
  await peticion(baseUrl, `/conductores/${chofer.usuario.id}/habilitacion`, {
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

async function viajeAbierto(adminToken, etiqueta) {
  const pasajero = await crearUsuario('pasajero', etiqueta);
  const conductor = await conductorDisponible(adminToken, etiqueta);

  const solicitud = await peticion(baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  assert.equal(solicitud.estado, 201, JSON.stringify(solicitud.cuerpo));

  const ofertas = await peticion(baseUrl, '/despacho/ofertas/me', { token: conductor.token });
  assert.equal(ofertas.cuerpo.ofertas.length, 1, 'el conductor debe recibir una oferta');
  const aceptacion = await peticion(baseUrl,
    `/despacho/ofertas/${ofertas.cuerpo.ofertas[0].id}/respuesta`, {
      method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
    });
  assert.equal(aceptacion.estado, 200, JSON.stringify(aceptacion.cuerpo));

  const viaje = await peticion(baseUrl, '/viajes', {
    method: 'POST', token: conductor.token,
    body: { solicitudId: solicitud.cuerpo.solicitud.id },
  });
  assert.equal(viaje.estado, 201, JSON.stringify(viaje.cuerpo));
  return { pasajero, conductor, viaje: viaje.cuerpo.viaje };
}

async function finalizarViaje({ pasajero, conductor, viaje }) {
  const arribo = await peticion(baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  assert.equal(arribo.estado, 200, JSON.stringify(arribo.cuerpo));

  const codigo = await peticion(baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token,
  });
  assert.equal(codigo.estado, 201, JSON.stringify(codigo.cuerpo));

  const inicio = await peticion(baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200, JSON.stringify(inicio.cuerpo));

  const fin = await peticion(baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));
}

/** Importe esperado con la versión vigente que devuelve la API, en centavos enteros. */
function totalEsperadoCentavos(parametros) {
  const base = Math.round(parametros.viaje.base * 100);
  const porKm = Math.round(parametros.viaje.porKm * 100);
  const porMinuto = Math.round(parametros.viaje.porMinuto * 100);
  const subtotal = base + Math.round(porKm * 2.45) + Math.round(porMinuto * 10);
  return Math.max(base, subtotal);
}

test('M7 PostgreSQL: órdenes del viaje, pago pendiente e idempotencia por HTTP', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const administrador = await crearUsuario('administrador', 'admin');
  const { pasajero, conductor, viaje } = await viajeAbierto(administrador.token, 'flujo');
  const intruso = await crearUsuario('pasajero', 'intruso');

  await finalizarViaje({ pasajero, conductor, viaje });

  const parametros = await peticion(baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(parametros.estado, 200, JSON.stringify(parametros.cuerpo));
  const vigentes = parametros.cuerpo.parametros;
  const esperadoCentavos = totalEsperadoCentavos(vigentes);

  // La orden nace pendiente porque el pasajero no tenía método al finalizar.
  const pendiente = await peticion(baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: pasajero.token,
  });
  assert.equal(pendiente.estado, 200, JSON.stringify(pendiente.cuerpo));
  assert.deepEqual(Object.keys(pendiente.cuerpo).sort(), ['ordenes', 'tarifa', 'viajeId']);
  assert.equal(pendiente.cuerpo.tarifa.importe, esperadoCentavos / 100);
  assert.equal(pendiente.cuerpo.tarifa.versionParametros, vigentes.version);
  assert.equal(pendiente.cuerpo.tarifa.cantidadPasajeros, 1);
  assert.equal(pendiente.cuerpo.ordenes.length, 1);
  const [orden] = pendiente.cuerpo.ordenes;
  assert.equal(orden.estado, 'pendiente');
  assert.equal(orden.motivoEstado, 'SIN_METODO_PAGO');
  assert.equal(orden.importe, esperadoCentavos / 100);

  // El conductor también lee el resumen; otro pasajero no.
  const comoChofer = await peticion(baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: conductor.token,
  });
  assert.equal(comoChofer.estado, 200);
  assert.deepEqual(comoChofer.cuerpo, pendiente.cuerpo);

  const ajena = await peticion(baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: intruso.token,
  });
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'ORDEN_AJENA');

  const detallePendiente = await peticion(baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: pasajero.token,
  });
  assert.equal(detallePendiente.estado, 200, JSON.stringify(detallePendiente.cuerpo));
  assert.deepEqual(detallePendiente.cuerpo.operaciones, []);

  // Todavía no hay operaciones persistidas: no hubo intento de cobro.
  const { rows: sinOperaciones } = await pool.query(
    'SELECT count(*)::int AS total FROM tarifas.operaciones WHERE orden_id = $1', [orden.id],
  );
  assert.equal(sinOperaciones[0].total, 0);

  const metodo = await peticion(baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token, body: { token: 'tok_visa_4242' },
  });
  assert.equal(metodo.estado, 201, JSON.stringify(metodo.cuerpo));

  const clave = `pago-${randomUUID()}`;
  const pago = await peticion(baseUrl, `/tarifas/me/ordenes/${orden.id}/pago`, {
    method: 'POST',
    token: pasajero.token,
    body: { metodoPagoId: metodo.cuerpo.metodo.id },
    headers: { 'idempotency-key': clave },
  });
  assert.equal(pago.estado, 200, JSON.stringify(pago.cuerpo));
  assert.equal(pago.cuerpo.orden.estado, 'capturada');
  assert.equal(pago.cuerpo.orden.metodoPagoId, metodo.cuerpo.metodo.id);
  assert.equal(
    Math.round(pago.cuerpo.orden.comision * 100) +
      Math.round(pago.cuerpo.orden.neto * 100),
    esperadoCentavos,
  );

  // Repetir con la misma clave devuelve la respuesta guardada y no duplica operaciones.
  const repetido = await peticion(baseUrl, `/tarifas/me/ordenes/${orden.id}/pago`, {
    method: 'POST',
    token: pasajero.token,
    body: { metodoPagoId: metodo.cuerpo.metodo.id },
    headers: { 'idempotency-key': clave },
  });
  assert.equal(repetido.estado, 200);
  assert.equal(repetido.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetido.cuerpo, pago.cuerpo);

  const detalle = await peticion(baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: pasajero.token,
  });
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.orden.estado, 'capturada');
  assert.deepEqual(
    detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura'],
  );

  const historial = await peticion(baseUrl, '/tarifas/me/pagos', { token: pasajero.token });
  assert.equal(historial.estado, 200);
  assert.equal(historial.cuerpo.total, 1);
  assert.equal(historial.cuerpo.ordenes[0].id, orden.id);
  assert.equal(historial.cuerpo.siguienteCursor, null);

  // Estado real en `tarifas.ordenes` y `tarifas.operaciones`.
  const { rows: filasOrden } = await pool.query(
    `SELECT estado, importe_centavos, comision_centavos, neto_centavos, metodo_pago_id,
            motivo_estado, detalle
       FROM tarifas.ordenes WHERE viaje_id = $1`,
    [viaje.id],
  );
  assert.equal(filasOrden.length, 1);
  const fila = filasOrden[0];
  assert.equal(fila.estado, 'capturada');
  assert.equal(fila.importe_centavos, esperadoCentavos);
  assert.equal(fila.comision_centavos + fila.neto_centavos, fila.importe_centavos);
  assert.equal(fila.metodo_pago_id, metodo.cuerpo.metodo.id);
  assert.equal(fila.motivo_estado, null);
  assert.equal(fila.detalle.versionParametros, vigentes.version);
  assert.equal(fila.detalle.totalCentavos, esperadoCentavos);

  const { rows: operaciones } = await pool.query(
    `SELECT tipo, estado, referencia, actor_usuario_id
       FROM tarifas.operaciones WHERE orden_id = $1 ORDER BY tipo`,
    [orden.id],
  );
  assert.deepEqual(operaciones.map((filaOperacion) => filaOperacion.tipo),
    ['autorizacion', 'captura']);
  assert.equal(
    operaciones.find((filaOperacion) => filaOperacion.tipo === 'autorizacion').referencia,
    `sim-aut-${orden.id}`,
  );
  assert.equal(
    operaciones.find((filaOperacion) => filaOperacion.tipo === 'captura').referencia,
    `sim-cap-${orden.id}`,
  );
  assert.ok(operaciones.every(
    (filaOperacion) => filaOperacion.actor_usuario_id === pasajero.usuario.id,
  ));
});
