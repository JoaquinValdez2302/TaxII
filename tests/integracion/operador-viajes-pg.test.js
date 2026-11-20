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
const PREFIJO = 'pg-operador-viajes-';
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
    console.error(`Pruebas del panel de operación con PostgreSQL omitidas: ${error.message}`);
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
      patente: `O${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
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

async function incorporar({ viaje }, acompanante) {
  const respuesta = await peticion(baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST', token: acompanante.token,
    body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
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

  return { pasajero, conductor, viaje: viaje.cuerpo.viaje };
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

async function listar(ruta, token) {
  return peticion(baseUrl, `/operador/viajes${ruta}`, { token });
}

test('M6 PostgreSQL: el panel de operación filtra, ordena, pagina y cuenta', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', 'admin');
  const operador = await crearUsuario('operador', 'operador');

  /**
   * La base es compartida con el resto de la suite: `estado=todos` sin filtro contaría los
   * viajes que dejan otros archivos. Por eso todas las lecturas se acotan a un usuario
   * propio. Un mismo acompañante participa en tres viajes con estados distintos: al cerrarse
   * cada uno queda libre para incorporarse al siguiente, y así `activo`, `finalizado`,
   * `cancelado` y `todos` se comparan sobre el mismo conjunto aislado.
   */
  const acompanante = await crearUsuario('pasajero', 'acompanante');

  const conductorUno = await conductorDisponible(admin.token, 1);
  const finalizado = await abrirViaje(conductorUno, 'pasajero-uno');
  await incorporar(finalizado, acompanante);
  await iniciar(finalizado);
  await finalizar(finalizado);

  const conductorDos = await conductorDisponible(admin.token, 2);
  const cancelado = await abrirViaje(conductorDos, 'pasajero-dos');
  await incorporar(cancelado, acompanante);
  const cancelacion = await peticion(baseUrl,
    `/viajes/${cancelado.viaje.id}/cancelacion-operador`, {
      method: 'POST', token: operador.token,
      body: { motivo: 'Cancelado desde el panel de operación' },
    });
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));

  const conductorTres = await conductorDisponible(admin.token, 3);
  const asignado = await abrirViaje(conductorTres, 'pasajero-tres');
  await incorporar(asignado, acompanante);

  // Fechas fijas: el orden del listado es determinista y, a igual instante, desempata el id.
  const fechas = new Map([
    [finalizado.viaje.id, '2026-02-01T10:00:00.000Z'],
    [cancelado.viaje.id, '2026-02-01T10:00:00.000Z'],
    [asignado.viaje.id, '2026-03-01T10:00:00.000Z'],
  ]);
  for (const [id, creadoEn] of fechas) {
    await pool.query('UPDATE viajes.viajes SET creado_en = $2 WHERE id = $1', [id, creadoEn]);
  }

  const delAcompanante = `clienteUsuarioId=${acompanante.usuarioId}`;

  const todos = await listar(`?estado=todos&${delAcompanante}`, operador.token);
  assert.equal(todos.estado, 200, JSON.stringify(todos.cuerpo));
  assert.equal(todos.cuerpo.total, 3);
  const empate = [finalizado.viaje.id, cancelado.viaje.id].sort().reverse();
  assert.deepEqual(
    todos.cuerpo.viajes.map((viaje) => viaje.id),
    [asignado.viaje.id, empate[0], empate[1]],
  );
  assert.equal(
    todos.cuerpo.viajes[0].clienteUsuarioId,
    asignado.pasajero.usuarioId,
    'el acompañante filtra el viaje, pero el principal sigue siendo el cliente del viaje',
  );

  const activos = await listar(`?${delAcompanante}`, operador.token);
  assert.equal(activos.cuerpo.total, 1);
  assert.deepEqual(activos.cuerpo.viajes.map((viaje) => viaje.id), [asignado.viaje.id]);

  const soloFinalizados = await listar(`?estado=finalizado&${delAcompanante}`, operador.token);
  assert.equal(soloFinalizados.cuerpo.total, 1);
  assert.equal(soloFinalizados.cuerpo.viajes[0].id, finalizado.viaje.id);

  const soloCancelados = await listar(`?estado=cancelado&${delAcompanante}`, operador.token);
  assert.equal(soloCancelados.cuerpo.total, 1);
  assert.equal(soloCancelados.cuerpo.viajes[0].id, cancelado.viaje.id);

  const porConductor = await listar(
    `?estado=todos&conductorUsuarioId=${conductorDos.usuarioId}`, operador.token,
  );
  assert.equal(porConductor.cuerpo.total, 1);
  assert.equal(porConductor.cuerpo.viajes[0].id, cancelado.viaje.id);

  const porPrincipal = await listar(
    `?estado=todos&clienteUsuarioId=${asignado.pasajero.usuarioId}`, operador.token,
  );
  assert.equal(porPrincipal.cuerpo.total, 1);
  assert.equal(porPrincipal.cuerpo.viajes[0].id, asignado.viaje.id);

  const primera = await listar(`?estado=todos&${delAcompanante}&limite=1`, operador.token);
  assert.equal(primera.cuerpo.total, 3);
  assert.equal(primera.cuerpo.viajes.length, 1);
  assert.equal(primera.cuerpo.siguienteCursor, '1');

  const segunda = await listar(
    `?estado=todos&${delAcompanante}&limite=1&cursor=${primera.cuerpo.siguienteCursor}`,
    operador.token,
  );
  assert.equal(segunda.cuerpo.total, 3);
  assert.equal(segunda.cuerpo.siguienteCursor, '2');

  const tercera = await listar(
    `?estado=todos&${delAcompanante}&limite=1&cursor=${segunda.cuerpo.siguienteCursor}`,
    operador.token,
  );
  assert.equal(tercera.cuerpo.total, 3);
  assert.equal(tercera.cuerpo.viajes.length, 1);
  assert.equal(tercera.cuerpo.siguienteCursor, null);

  assert.deepEqual(
    [...primera.cuerpo.viajes, ...segunda.cuerpo.viajes, ...tercera.cuerpo.viajes]
      .map((viaje) => viaje.id),
    [asignado.viaje.id, empate[0], empate[1]],
  );

  // Un cursor más allá del final no usa count(*) OVER (): informa el total real.
  const fueraDeRango = await listar(
    `?estado=todos&${delAcompanante}&cursor=100`, operador.token,
  );
  assert.equal(fueraDeRango.cuerpo.viajes.length, 0);
  assert.equal(fueraDeRango.cuerpo.total, 3);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);

  for (const consulta of ['?cursor=no-es-un-numero', '?limite=101', '?estado=volando']) {
    const rechazada = await listar(consulta, operador.token);
    assert.equal(rechazada.estado, 400, `consulta ${consulta}`);
  }

  const serializado = JSON.stringify(todos.cuerpo);
  for (const prohibido of ['codigoHash', 'codigo_hash', 'hashContrasena', '@test.local', '+54 11']) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

