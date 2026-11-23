import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearHistorialUbicacionesPg } from '../../src/infra/db/ubicacion/historialUbicacionesPg.js';
import { Posicion } from '../../src/dominio/ubicacion/modelos.js';

/**
 * Pruebas del historial durable de M4 contra PostgreSQL. Sólo ejercita
 * `ubicacion.historial_posiciones`: la vigencia (`posiciones_vigentes`) no se toca jamás.
 * El historial no tiene clave foránea hacia `identidad.usuarios`, así que se usan ids de
 * conductor generados sin crear usuarios (y sin consumir intentos de login).
 */
try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

const DATABASE_URL = process.env.DATABASE_URL;

let pool;
let historial;
let disponible = false;
const conductoresCreados = new Set();

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test', PERSISTENCIA: 'postgres', DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    historial = crearHistorialUbicacionesPg(pool);
    disponible = true;
  } catch (error) {
    console.error(`Pruebas historial M4/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  if (conductoresCreados.size > 0) {
    await pool.query(
      'DELETE FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = ANY($1::uuid[])',
      [[...conductoresCreados]],
    ).catch(() => {});
  }
  await pool.end();
});

function posicionNueva(conductorUsuarioId, { registradaEn = new Date(), recibidaEn } = {}) {
  return new Posicion({
    conductorUsuarioId,
    latitud: -34.6037,
    longitud: -58.3816,
    exactitudM: 5,
    rumbo: 90,
    geohash: '69y7pk',
    registradaEn,
    recibidaEn: recibidaEn ?? new Date(registradaEn.getTime() + 1),
  });
}

async function cantidadVigentes(conductorUsuarioId) {
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = $1',
    [conductorUsuarioId],
  );
  return rows[0].cantidad;
}

test('historial PostgreSQL: guardarPosicion inserta una fila y no toca posiciones_vigentes', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const conductor = randomUUID();
  conductoresCreados.add(conductor);
  const registradaEn = new Date('2026-11-05T12:00:00.000Z');

  await historial.guardarPosicion(posicionNueva(conductor, { registradaEn }));

  const { rows } = await pool.query(
    `SELECT id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo, geohash,
            registrada_en, recibida_en
     FROM ubicacion.historial_posiciones
     WHERE conductor_usuario_id = $1`,
    [conductor],
  );
  assert.equal(rows.length, 1);
  assert.ok(rows[0].id);
  assert.equal(rows[0].latitud, -34.6037);
  assert.equal(rows[0].exactitud_m, 5);
  assert.equal(rows[0].rumbo, 90);
  assert.equal(rows[0].geohash, '69y7pk');
  assert.equal(rows[0].registrada_en.getTime(), registradaEn.getTime());
  assert.equal(rows[0].recibida_en.getTime(), registradaEn.getTime() + 1);

  assert.equal(await cantidadVigentes(conductor), 0);
});

test('historial PostgreSQL: guardarPosiciones inserta el lote y devuelve [] sin posiciones', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const primero = randomUUID();
  const segundo = randomUUID();
  conductoresCreados.add(primero);
  conductoresCreados.add(segundo);
  const base = Date.now();

  assert.deepEqual(await historial.guardarPosiciones([]), []);

  await historial.guardarPosiciones([
    posicionNueva(primero, { registradaEn: new Date(base) }),
    posicionNueva(segundo, { registradaEn: new Date(base + 1_000) }),
    posicionNueva(primero, { registradaEn: new Date(base + 2_000) }),
  ]);

  const { rows } = await pool.query(
    `SELECT conductor_usuario_id, COUNT(*)::int AS cantidad
     FROM ubicacion.historial_posiciones
     WHERE conductor_usuario_id = ANY($1::uuid[])
     GROUP BY conductor_usuario_id`,
    [[primero, segundo]],
  );
  assert.equal(rows.length, 2);
  const porConductor = new Map(rows.map((fila) => [fila.conductor_usuario_id, fila.cantidad]));
  assert.equal(porConductor.get(primero), 2);
  assert.equal(porConductor.get(segundo), 1);

  assert.equal(await cantidadVigentes(primero), 0);
  assert.equal(await cantidadVigentes(segundo), 0);
});

test('historial PostgreSQL: podarHistorial borra hasta la marca y devuelve la cantidad', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const conductor = randomUUID();
  conductoresCreados.add(conductor);
  const base = Date.now();
  const corte = new Date(base - 10_000);

  await historial.guardarPosiciones([
    posicionNueva(conductor, {
      registradaEn: new Date(base - 60_000), recibidaEn: new Date(base - 60_000),
    }),
    posicionNueva(conductor, {
      registradaEn: new Date(base - 30_000), recibidaEn: new Date(base - 30_000),
    }),
    posicionNueva(conductor, { registradaEn: new Date(base), recibidaEn: new Date(base) }),
  ]);

  // El conteo esperado se mide antes, porque la poda abarca todo el historial compartido.
  const previas = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.historial_posiciones WHERE recibida_en < $1',
    [corte],
  );
  const podadas = await historial.podarHistorial({ hasta: corte });
  assert.equal(podadas, previas.rows[0].cantidad);

  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS cantidad FROM ubicacion.historial_posiciones WHERE conductor_usuario_id = $1',
    [conductor],
  );
  assert.equal(rows[0].cantidad, 1);
});
