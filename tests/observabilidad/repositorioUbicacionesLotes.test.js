import test from 'node:test';
import assert from 'node:assert/strict';
import { Posicion } from '../../src/dominio/ubicacion/modelos.js';
import { crearRepositorioUbicacionesLotes } from '../../src/infra/ubicacion/repositorioUbicacionesLotes.js';

function posicion(usuarioId, registradaEn, latitud = -34.6037) {
  return new Posicion({
    conductorUsuarioId: usuarioId,
    latitud,
    longitud: -58.3816,
    exactitudM: 5,
    rumbo: null,
    geohash: 'geohash',
    registradaEn,
    recibidaEn: registradaEn,
  });
}

function crearRepositorioFalso({ fallar = false } = {}) {
  const llamadas = [];
  const vigentes = new Map();
  const repositorio = {
    async guardarPosiciones(posiciones) {
      llamadas.push(posiciones);
      if (fallar) {
        throw new Error('falló el lote');
      }
      return posiciones.map((candidata) => {
        const actual = vigentes.get(candidata.conductorUsuarioId);
        if (actual && actual.registradaEn >= candidata.registradaEn) {
          return null;
        }
        vigentes.set(candidata.conductorUsuarioId, candidata);
        return candidata;
      });
    },
    async obtenerVigente(usuarioId) {
      return vigentes.get(usuarioId) ?? null;
    },
    async buscarVigentesEnCeldas() {
      return [];
    },
    async limpiarExpiradas() {
      return 0;
    },
    async podarHistorial() {
      return 0;
    },
  };
  return { repositorio, llamadas };
}

test('el decorador agrupa posiciones de conductores distintos en un lote', async () => {
  const { repositorio, llamadas } = crearRepositorioFalso();
  const { repositorio: lotes } = crearRepositorioUbicacionesLotes(repositorio, {
    maximo: 10,
    esperaMs: 50,
  });
  const ahora = new Date();

  const resultados = await Promise.all([
    lotes.guardarPosicion(posicion('a', ahora)),
    lotes.guardarPosicion(posicion('b', ahora)),
    lotes.guardarPosicion(posicion('c', ahora)),
  ]);

  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].length, 3);
  assert.deepEqual(resultados.map(Boolean), [true, true, true]);
});

test('el decorador descarta la posición superada por otra más nueva del mismo conductor', async () => {
  const { repositorio, llamadas } = crearRepositorioFalso();
  const { repositorio: lotes } = crearRepositorioUbicacionesLotes(repositorio, {
    maximo: 10,
    esperaMs: 50,
  });
  const base = Date.now();

  const resultados = await Promise.all([
    lotes.guardarPosicion(posicion('a', new Date(base), -34.6037)),
    lotes.guardarPosicion(posicion('a', new Date(base + 2_000), -34.6237)),
  ]);

  assert.equal(llamadas.length, 1);
  assert.deepEqual(resultados.map(Boolean), [false, true]);
  assert.equal(resultados[1].latitud, -34.6237);
});

test('el decorador hace flush antes de una lectura', async () => {
  const { repositorio, llamadas } = crearRepositorioFalso();
  const { repositorio: lotes } = crearRepositorioUbicacionesLotes(repositorio, {
    maximo: 100,
    esperaMs: 5_000,
  });
  const ahora = new Date();

  const guardada = lotes.guardarPosicion(posicion('a', ahora, -34.6337));
  const vigente = await lotes.obtenerVigente('a');
  assert.ok(await guardada);

  assert.equal(llamadas.length, 1);
  assert.equal(vigente.latitud, -34.6337);
});

test('el decorador propaga el error del lote a todas las posiciones pendientes', async () => {
  const { repositorio } = crearRepositorioFalso({ fallar: true });
  const { repositorio: lotes } = crearRepositorioUbicacionesLotes(repositorio, {
    maximo: 10,
    esperaMs: 50,
  });
  const ahora = new Date();

  await assert.rejects(Promise.all([
    lotes.guardarPosicion(posicion('a', ahora)),
    lotes.guardarPosicion(posicion('b', ahora)),
  ]), /falló el lote/);
});

test('cerrar el decorador hace el flush final', async () => {
  const { repositorio, llamadas } = crearRepositorioFalso();
  const { repositorio: lotes, cerrar } = crearRepositorioUbicacionesLotes(repositorio, {
    maximo: 100,
    esperaMs: 5_000,
  });

  const guardada = lotes.guardarPosicion(posicion('a', new Date()));
  await cerrar();
  assert.ok(await guardada);

  assert.equal(llamadas.length, 1);
  await assert.rejects(lotes.guardarPosicion(posicion('b', new Date())), /cerrado/);
});
