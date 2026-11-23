import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { Posicion } from '../../src/dominio/ubicacion/modelos.js';
import { codificarGeohash } from '../../src/dominio/ubicacion/valores.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m4-';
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
      RATE_LIMIT_LOGIN_MAX: '100',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M4/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    const { rows } = await pool.query(
      'SELECT id FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`],
    );
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      await pool.query('DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])', [ids]);
    }
    await pool.end();
  }
});

function posicionNueva(usuarioId, { latitud = -34.6037, longitud = -58.3816, registradaEn = new Date() } = {}) {
  return new Posicion({
    conductorUsuarioId: usuarioId,
    latitud,
    longitud,
    exactitudM: 5,
    rumbo: 90,
    geohash: codificarGeohash(latitud, longitud, 6),
    registradaEn,
    recibidaEn: new Date(registradaEn.getTime() + 1),
  });
}

async function crearUsuario(rol) {
  const email = `${PREFIJO}${randomUUID()}@test.local`;
  const registro = await peticion(baseUrl, '/auth/registro', {
    method: 'POST', body: { email, nombre: 'Usuario M4', contrasena: 'Password123!', rol },
  });
  assert.equal(registro.estado, 201);
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  return { usuarioId: login.cuerpo.usuario.id, token: login.cuerpo.tokens.acceso };
}

test('M4 PostgreSQL: upsert, fuera de orden e historial', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const { usuarioId } = await crearUsuario('chofer');
  const repositorio = aplicacion.repositorios.ubicacion;

  const primera = await repositorio.guardarPosicion(posicionNueva(
    usuarioId, { registradaEn: new Date('2026-11-05T12:00:00.000Z') },
  ));
  assert.ok(primera);
  const segunda = await repositorio.guardarPosicion(posicionNueva(
    usuarioId, { latitud: -34.6137, registradaEn: new Date('2026-11-05T12:00:05.000Z') },
  ));
  assert.ok(segunda);
  assert.equal(segunda.latitud, -34.6137);

  const fueraDeOrden = await repositorio.guardarPosicion(posicionNueva(
    usuarioId, { registradaEn: new Date('2026-11-05T11:59:00.000Z') },
  ));
  assert.equal(fueraDeOrden, null);

  const vigente = await repositorio.obtenerVigente(usuarioId);
  assert.equal(vigente.latitud, -34.6137);

  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = $1',
    [usuarioId],
  );
  assert.equal(rows[0].cantidad, 1);
  const historial = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = $1',
    [usuarioId],
  );
  assert.equal(historial.rows[0].cantidad, 2);
});

test('M4 PostgreSQL: cincuenta ingesta simultáneas dejan una sola fila vigente con la marca más nueva', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const { usuarioId } = await crearUsuario('chofer');
  const repositorio = aplicacion.repositorios.ubicacion;
  const base = new Date('2026-11-05T12:00:00.000Z').getTime();

  const resultados = await Promise.all(Array.from({ length: 50 }, (_, indice) =>
    repositorio.guardarPosicion(posicionNueva(usuarioId, {
      registradaEn: new Date(base + indice * 2_000),
    }))));

  const aceptadas = resultados.filter(Boolean);
  assert.ok(aceptadas.length > 0);

  const { rows } = await pool.query(
    'SELECT registrada_en, COUNT(*) OVER ()::int AS cantidad FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = $1',
    [usuarioId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cantidad, 1);
  assert.equal(rows[0].registrada_en.getTime(), base + 49 * 2_000);

  const historial = await pool.query(
    'SELECT COUNT(*)::int AS cantidad, MIN(registrada_en) AS minima, MAX(registrada_en) AS maxima FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = $1',
    [usuarioId],
  );
  assert.equal(historial.rows[0].cantidad, aceptadas.length);
  assert.equal(historial.rows[0].maxima.getTime(), base + 49 * 2_000);
  assert.ok(historial.rows[0].minima >= new Date(base));
});

test('M4 PostgreSQL: guardarPosiciones conserva la posición más nueva por conductor', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const primero = await crearUsuario('chofer');
  const segundo = await crearUsuario('chofer');
  const repositorio = aplicacion.repositorios.ubicacion;
  const base = Date.now();

  const resultados = await repositorio.guardarPosiciones([
    posicionNueva(primero.usuarioId, { registradaEn: new Date(base) }),
    posicionNueva(segundo.usuarioId, { registradaEn: new Date(base + 1_000) }),
    posicionNueva(primero.usuarioId, {
      latitud: -34.6237, registradaEn: new Date(base + 2_000),
    }),
  ]);

  assert.deepEqual(resultados.map(Boolean), [false, true, true]);
  const vigente = await repositorio.obtenerVigente(primero.usuarioId);
  assert.equal(vigente.latitud, -34.6237);
  assert.equal(vigente.registradaEn.getTime(), base + 2_000);

  const historial = await pool.query(
    `SELECT conductor_usuario_id, COUNT(*)::int AS cantidad
     FROM ubicacion.historial_posiciones
     WHERE conductor_usuario_id = ANY($1::uuid[])
     GROUP BY conductor_usuario_id
     ORDER BY conductor_usuario_id`,
    [[primero.usuarioId, segundo.usuarioId]],
  );
  assert.equal(historial.rows.length, 2);
  assert.deepEqual(historial.rows.map((fila) => fila.cantidad), [1, 1]);
});

test('M4 PostgreSQL: TTL en búsqueda, limpieza de expiradas y poda del historial', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const { usuarioId } = await crearUsuario('chofer');
  const repositorio = aplicacion.repositorios.ubicacion;
  const ahora = Date.now();
  const vieja = posicionNueva(usuarioId, { registradaEn: new Date(ahora - 120_000) });
  vieja.recibidaEn = new Date(ahora - 120_000);
  await repositorio.guardarPosicion(vieja);

  const geohashes = [codificarGeohash(-34.6037, -58.3816, 6)];
  const frescas = await repositorio.buscarVigentesEnCeldas({
    geohashes,
    desde: new Date(ahora - 60_000),
  });
  assert.ok(!frescas.some((posicion) => posicion.conductorUsuarioId === usuarioId));
  const todas = await repositorio.buscarVigentesEnCeldas({
    geohashes,
    desde: new Date(ahora - 180_000),
  });
  assert.ok(todas.some((posicion) => posicion.conductorUsuarioId === usuarioId));

  const hastaExpiradas = new Date(ahora - 60_000);
  const previasVigentes = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.posiciones_vigentes WHERE recibida_en < $1',
    [hastaExpiradas],
  );
  const expiradas = await repositorio.limpiarExpiradas({ hasta: hastaExpiradas });
  assert.equal(expiradas, previasVigentes.rows[0].cantidad);
  assert.equal(await repositorio.obtenerVigente(usuarioId), null);

  const hastaPoda = new Date(ahora - 60_000);
  const previoHistorial = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.historial_posiciones WHERE recibida_en < $1',
    [hastaPoda],
  );
  const podadas = await repositorio.podarHistorial({ hasta: hastaPoda });
  assert.equal(podadas, previoHistorial.rows[0].cantidad);
});

test('M4 PostgreSQL: ingesta sin perfil conectado se rechaza y ETA responde sobre HTTP', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const chofer = await crearUsuario('chofer');
  const pasajero = await crearUsuario('pasajero');

  const ingesta = await peticion(baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token,
    body: { latitud: -34.6037, longitud: -58.3816 },
  });
  assert.equal(ingesta.estado, 409);
  assert.equal(ingesta.cuerpo.error.codigo, 'CONDUCTOR_NO_CONECTADO');

  const eta = await peticion(baseUrl,
    '/ubicaciones/eta?origenLatitud=-34.6037&origenLongitud=-58.3816' +
    '&destinoLatitud=-34.6137&destinoLongitud=-58.3816', {
      token: pasajero.token,
    });
  assert.equal(eta.estado, 200);
  assert.ok(eta.cuerpo.distanciaMetros > 1_000);
  assert.ok(eta.cuerpo.duracionSegundos > 100);
});
