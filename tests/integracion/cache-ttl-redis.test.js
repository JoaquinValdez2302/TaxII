import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearRepositorioUbicacionesRedis } from '../../src/infra/ubicacion/repositorioUbicacionesRedis.js';
import { Posicion } from '../../src/dominio/ubicacion/modelos.js';

/**
 * Ejercicios del repositorio de vigencia sobre Redis (ADR 12, decisión 1). Requieren
 * `REDIS_URL`; sin esa variable se omiten. El `historial` es un stub que registra las
 * llamadas para verificar que sólo las posiciones aceptadas llegan a la escritura durable.
 *
 * El paquete `redis` se importa dinámicamente dentro del `before`: cargarlo cuesta varios
 * segundos y estas pruebas se omiten en los ambientes sin Redis.
 *
 * El TTL viaja a Redis en segundos (EXPIRE con ceil(ttlMs/1000)), así que con `TTL_MS = 200`
 * la expiración real ocurre al segundo 1: los márgenes de espera lo contemplan.
 */
const REDIS_URL = process.env.REDIS_URL;
const TTL_MS = 200;

let clienteRedis;
let disponible = false;

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

before(async () => {
  if (!REDIS_URL) return;
  try {
    const modulo = await import('redis');
    const createClient = modulo.createClient ?? modulo.default?.createClient;
    clienteRedis = createClient({ url: REDIS_URL });
    await clienteRedis.connect();
    await clienteRedis.flushDb();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M4/Redis omitidas: ${error.message}`);
    await clienteRedis?.quit().catch(() => {});
    clienteRedis = null;
  }
});

after(async () => {
  if (clienteRedis) await clienteRedis.quit().catch(() => {});
});

function crearHistorial() {
  return {
    individuales: [],
    lotes: [],
    podas: [],
    async guardarPosicion(posicion) {
      this.individuales.push(posicion);
    },
    async guardarPosiciones(posiciones) {
      this.lotes.push(posiciones);
    },
    async podarHistorial({ hasta }) {
      this.podas.push(hasta);
      return 42;
    },
  };
}

function crearRepositorio({ ttlMs = TTL_MS } = {}) {
  const historial = crearHistorial();
  const repositorio = crearRepositorioUbicacionesRedis({
    clienteRedis, historial, ttlMs, logger: null,
  });
  return { repositorio, historial };
}

function posicion(conductorUsuarioId, {
  latitud = -34.6037, longitud = -58.3816, exactitudM = 5, rumbo = 90,
  geohash = 'celda-a',
  registradaEn = new Date(), recibidaEn = new Date(registradaEn.getTime() + 1),
} = {}) {
  return new Posicion({
    conductorUsuarioId, latitud, longitud, exactitudM, rumbo, geohash,
    registradaEn, recibidaEn,
  });
}

test('Redis: last-write-wins descarta la posición más vieja y conserva la más nueva', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio, historial } = crearRepositorio();
  const conductor = randomUUID();
  const base = Date.now();

  assert.ok(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base), latitud: -34.6037,
  })));
  assert.ok(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base + 1_000), latitud: -34.6137,
  })));
  assert.equal(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base - 5_000), latitud: -34.6237,
  })), null);
  // Un empate de marca también se descarta, como el upsert condicional de PostgreSQL.
  assert.equal(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base + 1_000), latitud: -34.6337,
  })), null);

  const vigente = await repositorio.obtenerVigente(conductor);
  assert.ok(vigente instanceof Posicion);
  assert.equal(vigente.latitud, -34.6137);
  assert.equal(vigente.exactitudM, 5);
  assert.equal(vigente.rumbo, 90);
  assert.equal(vigente.registradaEn.getTime(), base + 1_000);

  assert.equal(historial.individuales.length, 2);
  assert.deepEqual(
    historial.individuales.map((pos) => pos.registradaEn.getTime()),
    [base, base + 1_000],
  );
});

test('Redis: la clave vigente expira al cumplirse el TTL y no aparece en las celdas', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio } = crearRepositorio();
  const conductor = randomUUID();

  assert.ok(await repositorio.guardarPosicion(posicion(conductor)));
  // EXPIRE trabaja en segundos: ceil(200/1000) = 1.
  assert.equal(await clienteRedis.ttl(`ubicacion:vigente:${conductor}`), 1);
  assert.ok(await repositorio.obtenerVigente(conductor));

  await dormir(1_500);

  assert.equal(await repositorio.obtenerVigente(conductor), null);
  // El miembro sigue en la celda (la poda es diferida) pero su hash ya no existe: se omite.
  const buscadas = await repositorio.buscarVigentesEnCeldas({
    geohashes: ['celda-a'], desde: new Date(Date.now() - 60_000),
  });
  assert.equal(buscadas.length, 0);
});

test('Redis: buscarVigentesEnCeldas filtra por celda y por la ventana de vigencia', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  // TTL holgado: la ventana la fija el score del miembro, no la expiración de la clave.
  const { repositorio } = crearRepositorio({ ttlMs: 10_000 });
  const ahora = Date.now();
  const dentro = randomUUID();
  const fuera = randomUUID();
  const otraCelda = randomUUID();

  await repositorio.guardarPosicion(posicion(dentro, {
    geohash: 'celda-a',
    registradaEn: new Date(ahora - 9_000), recibidaEn: new Date(ahora - 9_000),
  }));
  await repositorio.guardarPosicion(posicion(fuera, {
    geohash: 'celda-a', registradaEn: new Date(ahora), recibidaEn: new Date(ahora),
  }));
  await repositorio.guardarPosicion(posicion(otraCelda, {
    geohash: 'celda-b', registradaEn: new Date(ahora), recibidaEn: new Date(ahora),
  }));

  assert.deepEqual(
    await repositorio.buscarVigentesEnCeldas({ geohashes: [], desde: new Date() }),
    [],
  );

  const amplia = await repositorio.buscarVigentesEnCeldas({
    geohashes: ['celda-a'], desde: new Date(ahora - 60_000),
  });
  assert.deepEqual(
    amplia.map((pos) => pos.conductorUsuarioId).sort(),
    [dentro, fuera].sort(),
  );

  // Score de `dentro` = ahora - 9s + 10s = ahora + 1s: queda fuera de la ventana estrecha.
  const estrecha = await repositorio.buscarVigentesEnCeldas({
    geohashes: ['celda-a'], desde: new Date(ahora + 2_000),
  });
  assert.deepEqual(estrecha.map((pos) => pos.conductorUsuarioId), [fuera]);
});

test('Redis: una posición más nueva mueve al conductor de celda', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio } = crearRepositorio({ ttlMs: 10_000 });
  const conductor = randomUUID();
  const base = Date.now();

  await repositorio.guardarPosicion(posicion(conductor, {
    geohash: 'celda-a', registradaEn: new Date(base), recibidaEn: new Date(base),
  }));
  await repositorio.guardarPosicion(posicion(conductor, {
    geohash: 'celda-b',
    registradaEn: new Date(base + 1_000), recibidaEn: new Date(base + 1_000),
  }));

  const enA = await repositorio.buscarVigentesEnCeldas({
    geohashes: ['celda-a'], desde: new Date(base),
  });
  assert.equal(enA.length, 0);
  const enB = await repositorio.buscarVigentesEnCeldas({
    geohashes: ['celda-b'], desde: new Date(base),
  });
  assert.equal(enB.length, 1);
  assert.equal(enB[0].conductorUsuarioId, conductor);
});

test('Redis: limpiarExpiradas cuenta los miembros vencidos y conserva los frescos', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio } = crearRepositorio();
  const a = randomUUID();
  const b = randomUUID();
  const c = randomUUID();

  await repositorio.guardarPosiciones([
    posicion(a, { geohash: 'celda-a' }),
    posicion(b, { geohash: 'celda-a' }),
    posicion(c, { geohash: 'celda-b' }),
  ]);

  // Nada vencido respecto de un corte en el pasado.
  assert.equal(
    await repositorio.limpiarExpiradas({ hasta: new Date(Date.now() - 10_000) }),
    0,
  );

  // Tras el TTL (score = recibidaEn + 200), los tres miembros quedan vencidos.
  await dormir(600);
  assert.equal(await repositorio.limpiarExpiradas({ hasta: new Date() }), 3);
  assert.equal(await repositorio.limpiarExpiradas({ hasta: new Date() }), 0);
});

test('Redis: el historial recibe sólo las posiciones aceptadas', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio, historial } = crearRepositorio();
  const conductor = randomUUID();
  const base = Date.now();

  assert.ok(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base),
  })));
  assert.equal(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base - 1_000),
  })), null);
  assert.ok(await repositorio.guardarPosicion(posicion(conductor, {
    registradaEn: new Date(base + 1_000),
  })));

  assert.equal(historial.individuales.length, 2);
  assert.deepEqual(
    historial.individuales.map((pos) => pos.registradaEn.getTime()),
    [base, base + 1_000],
  );
});

test('Redis: guardarPosiciones conserva la semántica de ganador por conductor', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio, historial } = crearRepositorio();
  const primero = randomUUID();
  const segundo = randomUUID();
  const base = Date.now();

  assert.deepEqual(await repositorio.guardarPosiciones([]), []);
  assert.equal(historial.lotes.length, 0);

  // La primera del lote pierde contra la segunda del mismo conductor.
  const resultados = await repositorio.guardarPosiciones([
    posicion(primero, { registradaEn: new Date(base) }),
    posicion(segundo, { registradaEn: new Date(base + 1_000) }),
    posicion(primero, { latitud: -34.6237, registradaEn: new Date(base + 2_000) }),
  ]);
  assert.deepEqual(resultados.map(Boolean), [false, true, true]);

  const vigente = await repositorio.obtenerVigente(primero);
  assert.equal(vigente.latitud, -34.6237);
  assert.equal(vigente.registradaEn.getTime(), base + 2_000);

  // El historial recibió un solo lote con las aceptadas, en orden de entrada.
  assert.equal(historial.lotes.length, 1);
  assert.deepEqual(
    historial.lotes[0].map((pos) => pos.conductorUsuarioId),
    [segundo, primero],
  );

  // Un ganador del lote que no supera la marca guardada también se descarta.
  const resultadosViejos = await repositorio.guardarPosiciones([
    posicion(primero, { registradaEn: new Date(base - 50_000) }),
    posicion(segundo, { registradaEn: new Date(base + 3_000) }),
  ]);
  assert.deepEqual(resultadosViejos.map(Boolean), [false, true]);
  assert.equal(
    (await repositorio.obtenerVigente(primero)).registradaEn.getTime(),
    base + 2_000,
  );
});

test('Redis: el mapeo conserva los campos anulables y las marcas como Date', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio } = crearRepositorio();
  const conductor = randomUUID();
  const registradaEn = new Date('2026-11-21T12:00:00.000Z');
  const recibidaEn = new Date('2026-11-21T12:00:01.000Z');

  await repositorio.guardarPosicion(new Posicion({
    conductorUsuarioId: conductor,
    latitud: -34.6037,
    longitud: -58.3816,
    exactitudM: null,
    rumbo: null,
    geohash: 'celda-a',
    registradaEn,
    recibidaEn,
  }));

  const vigente = await repositorio.obtenerVigente(conductor);
  assert.ok(vigente);
  assert.equal(vigente.conductorUsuarioId, conductor);
  assert.equal(vigente.exactitudM, null);
  assert.equal(vigente.rumbo, null);
  assert.ok(vigente.registradaEn instanceof Date);
  assert.ok(vigente.recibidaEn instanceof Date);
  assert.equal(vigente.registradaEn.getTime(), registradaEn.getTime());
  assert.equal(vigente.recibidaEn.getTime(), recibidaEn.getTime());
});

test('Redis: podarHistorial delega en el historial durable', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  await clienteRedis.flushDb();
  const { repositorio, historial } = crearRepositorio();
  const hasta = new Date('2026-11-20T00:00:00.000Z');

  assert.equal(await repositorio.podarHistorial({ hasta }), 42);
  assert.equal(historial.podas.length, 1);
  assert.equal(historial.podas[0].getTime(), hasta.getTime());
});
