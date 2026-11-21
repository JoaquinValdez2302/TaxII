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
const PREFIJO = 'pg-m7-liquidaciones-http-';
const CONTRASENA = 'Password123!';
const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DOCUMENTO = { referencia: 'ref-prueba-m7-liquidaciones', venceEn: '2090-12-31' };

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
      // Cada usuario de prueba se registra y hace login; el límite por omisión es 5.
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
    console.error(`Pruebas HTTP de liquidaciones M7 con PostgreSQL omitidas: ${error.message}`);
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
    // M7 primero: líneas de liquidación -> liquidaciones -> operaciones -> órdenes -> métodos.
    await pool.query(
      `DELETE FROM tarifas.liquidacion_ordenes
        WHERE liquidacion_id IN (
          SELECT id FROM tarifas.liquidaciones WHERE conductor_usuario_id = ANY($1::uuid[])
        )
           OR orden_id IN (
             SELECT id FROM tarifas.ordenes
              WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])
           )`,
      [ids],
    ).catch(() => {});
    await pool.query(
      'DELETE FROM tarifas.liquidaciones WHERE conductor_usuario_id = ANY($1::uuid[])',
      [ids],
    ).catch(() => {});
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
       VALUES ($1, $2, 'Personal M7 liquidaciones', $3, $4, 'activo', NOW(), NOW())`,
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
      patente: `LQ${randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase()}`,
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

function diaUtc(valor = new Date()) {
  return valor.toISOString().slice(0, 10);
}

test('M7 PostgreSQL: liquidación por HTTP, pago simulado e idempotencia', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const administrador = await crearUsuario('administrador', 'admin');
  const operador = await crearUsuario('operador', 'operador');
  const { pasajero, conductor, viaje } = await viajeAbierto(administrador.token, 'flujo');

  // El método se registra antes de finalizar para que M6 capture la orden automáticamente.
  const metodo = await peticion(baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token, body: { token: 'tok_visa_4242' },
  });
  assert.equal(metodo.estado, 201, JSON.stringify(metodo.cuerpo));

  await finalizarViaje({ pasajero, conductor, viaje });
  const ordenes = await peticion(baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: pasajero.token,
  });
  assert.equal(ordenes.estado, 200, JSON.stringify(ordenes.cuerpo));
  const [orden] = ordenes.cuerpo.ordenes;
  assert.equal(orden.estado, 'capturada');
  const importeCentavos = Math.round(orden.importe * 100);
  assert.ok(importeCentavos > 0);

  const hoy = diaUtc();
  const cuerpo = { conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: hoy };
  const clave = `liq-${randomUUID()}`;
  const alta = await peticion(baseUrl, '/admin/tarifas/liquidaciones', {
    method: 'POST', token: operador.token, body: cuerpo,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(alta.estado, 201, JSON.stringify(alta.cuerpo));
  assert.equal(alta.cuerpo.creada, true);
  const { liquidacion } = alta.cuerpo;
  assert.equal(liquidacion.conductorUsuarioId, conductor.usuario.id);
  assert.equal(liquidacion.estado, 'pendiente');
  assert.equal(liquidacion.cantidadOrdenes, 1);
  assert.equal(Math.round(liquidacion.totalBruto * 100), importeCentavos);
  assert.equal(
    Math.round(liquidacion.comision * 100) + Math.round(liquidacion.totalNeto * 100),
    importeCentavos,
  );
  assert.equal(alta.cuerpo.ordenes.length, 1);
  assert.equal(alta.cuerpo.ordenes[0].ordenId, orden.id);

  // Replay por Idempotency-Key y repetición por clave de negocio con otra clave.
  const replay = await peticion(baseUrl, '/admin/tarifas/liquidaciones', {
    method: 'POST', token: operador.token, body: cuerpo,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(replay.estado, 201);
  assert.equal(replay.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(replay.cuerpo, alta.cuerpo);

  const existente = await peticion(baseUrl, '/admin/tarifas/liquidaciones', {
    method: 'POST', token: operador.token, body: cuerpo,
    headers: { 'idempotency-key': `liq-${randomUUID()}` },
  });
  assert.equal(existente.estado, 200, JSON.stringify(existente.cuerpo));
  assert.equal(existente.cuerpo.creada, false);
  assert.equal(existente.cuerpo.liquidacion.id, liquidacion.id);

  // El conductor ve su liquidación y el detalle con la línea de la orden.
  const propias = await peticion(baseUrl, '/tarifas/me/liquidaciones', {
    token: conductor.token,
  });
  assert.equal(propias.estado, 200, JSON.stringify(propias.cuerpo));
  assert.equal(propias.cuerpo.total, 1);
  assert.equal(propias.cuerpo.liquidaciones[0].id, liquidacion.id);

  const detalle = await peticion(baseUrl, `/tarifas/liquidaciones/${liquidacion.id}`, {
    token: conductor.token,
  });
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
  assert.equal(detalle.cuerpo.ordenes.length, 1);
  assert.equal(detalle.cuerpo.ordenes[0].ordenId, orden.id);
  assert.equal(Math.round(detalle.cuerpo.ordenes[0].importe * 100), importeCentavos);

  // Pago simulado idempotente.
  const clavePago = `pago-${randomUUID()}`;
  const pago = await peticion(baseUrl, `/admin/tarifas/liquidaciones/${liquidacion.id}/pago`, {
    method: 'POST', token: operador.token, body: {},
    headers: { 'idempotency-key': clavePago },
  });
  assert.equal(pago.estado, 200, JSON.stringify(pago.cuerpo));
  assert.equal(pago.cuerpo.liquidacion.estado, 'liquidada');
  assert.equal(pago.cuerpo.liquidacion.referencia, `sim-liq-${liquidacion.id}`);
  assert.equal(pago.cuerpo.liquidacion.liquidadaPor, operador.usuario.id);

  const replayPago = await peticion(
    baseUrl, `/admin/tarifas/liquidaciones/${liquidacion.id}/pago`, {
      method: 'POST', token: operador.token, body: {},
      headers: { 'idempotency-key': clavePago },
    },
  );
  assert.equal(replayPago.estado, 200);
  assert.equal(replayPago.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(replayPago.cuerpo, pago.cuerpo);

  // El filtro administrativo por estado devuelve la liquidación ya pagada.
  const liquidadas = await peticion(
    baseUrl, '/admin/tarifas/liquidaciones?estado=liquidada', { token: operador.token },
  );
  assert.equal(liquidadas.estado, 200, JSON.stringify(liquidadas.cuerpo));
  assert.equal(liquidadas.cuerpo.total, 1);
  assert.equal(liquidadas.cuerpo.liquidaciones[0].id, liquidacion.id);

  // Estado real en las dos tablas de liquidaciones.
  const { rows: filas } = await pool.query(
    `SELECT estado, referencia, total_bruto_centavos, comision_centavos,
            total_neto_centavos, cantidad_ordenes, liquidada_por
       FROM tarifas.liquidaciones WHERE id = $1`,
    [liquidacion.id],
  );
  assert.equal(filas.length, 1);
  const fila = filas[0];
  assert.equal(fila.estado, 'liquidada');
  assert.equal(fila.referencia, `sim-liq-${liquidacion.id}`);
  assert.equal(fila.total_bruto_centavos, importeCentavos);
  assert.equal(fila.comision_centavos + fila.total_neto_centavos, fila.total_bruto_centavos);
  assert.equal(fila.cantidad_ordenes, 1);
  assert.equal(fila.liquidada_por, operador.usuario.id);

  const { rows: lineas } = await pool.query(
    `SELECT orden_id, importe_centavos, comision_centavos, neto_centavos
       FROM tarifas.liquidacion_ordenes WHERE liquidacion_id = $1`,
    [liquidacion.id],
  );
  assert.equal(lineas.length, 1);
  assert.equal(lineas[0].orden_id, orden.id);
  assert.equal(lineas[0].importe_centavos, importeCentavos);
  assert.equal(
    lineas[0].comision_centavos + lineas[0].neto_centavos,
    lineas[0].importe_centavos,
  );
});
