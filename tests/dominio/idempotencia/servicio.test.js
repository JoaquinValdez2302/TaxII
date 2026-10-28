import test from 'node:test';
import assert from 'node:assert/strict';
import { crearServicioIdempotencia } from '../../../src/dominio/idempotencia/servicio.js';
import { crearRepositorioIdempotenciaMemoria } from '../../../src/infra/memoria/idempotencia/repositorioIdempotenciaMemoria.js';

function crearEntorno({ ttlMs = 1_000 } = {}) {
  let ahora = new Date('2026-01-01T00:00:00.000Z');
  const reloj = { ahora: () => new Date(ahora) };
  const repositorio = crearRepositorioIdempotenciaMemoria();
  const servicio = crearServicioIdempotencia({ repositorio, reloj, ttlMs });

  return {
    servicio,
    avanzar: (ms) => {
      ahora = new Date(ahora.getTime() + ms);
    },
  };
}

test('misma clave y cuerpo devuelve la respuesta guardada sin repetir la operación', async () => {
  const { servicio } = crearEntorno();
  let ejecuciones = 0;
  const operacion = async () => {
    ejecuciones += 1;
    return { estadoHttp: 201, cuerpo: { id: 'recurso-1' } };
  };

  const primera = await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h', operacion });
  const segunda = await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h', operacion });

  assert.equal(ejecuciones, 1);
  assert.equal(primera.reutilizada, false);
  assert.equal(segunda.reutilizada, true);
  assert.deepEqual(segunda.cuerpo, { id: 'recurso-1' });
  assert.equal(segunda.estadoHttp, 201);
});

test('misma clave con cuerpo distinto produce conflicto', async () => {
  const { servicio } = crearEntorno();
  const operacion = async () => ({ estadoHttp: 201, cuerpo: { id: 'x' } });

  await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h1', operacion });

  await assert.rejects(
    servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h2', operacion }),
    { codigo: 'CLAVE_IDEMPOTENCIA_REUTILIZADA' },
  );
});

test('la clave puede reutilizarse después del vencimiento', async () => {
  const { servicio, avanzar } = crearEntorno({ ttlMs: 1_000 });
  let ejecuciones = 0;
  const operacion = async () => {
    ejecuciones += 1;
    return { estadoHttp: 201, cuerpo: { id: ejecuciones } };
  };

  await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h1', operacion });
  avanzar(1_001);
  const segunda = await servicio.ejecutar({
    alcance: 'a',
    clave: 'k',
    huella: 'h2',
    operacion,
  });

  assert.equal(ejecuciones, 2);
  assert.equal(segunda.reutilizada, false);
});

test('una operación fallida libera la clave para reintentar', async () => {
  const { servicio } = crearEntorno();
  let intentos = 0;
  const falla = async () => {
    intentos += 1;
    throw new Error('falla');
  };
  const exito = async () => {
    intentos += 1;
    return { estadoHttp: 201, cuerpo: { id: 'ok' } };
  };

  await assert.rejects(servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h', operacion: falla }));

  const reintento = await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h', operacion: exito });
  assert.equal(intentos, 2);
  assert.equal(reintento.estadoHttp, 201);
});

test('rechaza claves con formato inválido y separa por alcance', async () => {
  const { servicio } = crearEntorno();
  const operacion = async () => ({ estadoHttp: 200, cuerpo: { ok: true } });

  await assert.rejects(
    servicio.ejecutar({ alcance: 'a', clave: 'con espacios', huella: 'h', operacion }),
    { codigo: 'CLAVE_IDEMPOTENCIA_INVALIDA' },
  );

  await servicio.ejecutar({ alcance: 'a', clave: 'k', huella: 'h', operacion });
  const otroAlcance = await servicio.ejecutar({
    alcance: 'b',
    clave: 'k',
    huella: 'h',
    operacion,
  });
  assert.equal(otroAlcance.reutilizada, false);
});
