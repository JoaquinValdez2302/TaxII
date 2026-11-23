import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearRepositorioOutboxMemoria } from '../../src/infra/mensajeria/repositorioOutboxMemoria.js';
import { crearPublicadorMemoria } from '../../src/infra/mensajeria/publicadorMemoria.js';
import { crearRelayOutbox } from '../../src/infra/mensajeria/relayOutbox.js';
import { crearRepositorioDespachoMemoria } from '../../src/infra/memoria/despacho/repositorioDespachoMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { EventoDespacho } from '../../src/dominio/despacho/modelos.js';
import { OperacionPago } from '../../src/dominio/tarifas/modelos.js';

const loggerSilencioso = {
  debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
};

test('el repositorio en memoria respeta el ciclo de reclamo y reintento', async () => {
  const repositorio = crearRepositorioOutboxMemoria();
  const base = new Date(1_000);
  // Los ids de B y C comparten `creadoEn`, así que su orden sale del desempate por `id`;
  // se fijan valores con orden lexicográfico conocido para que la aserción sea
  // determinista (con `randomUUID()` el desempate era una moneda al aire).
  const idA = '10000000-0000-4000-8000-000000000001';
  const idB = '10000000-0000-4000-8000-000000000002';
  const idC = '10000000-0000-4000-8000-000000000003';

  await repositorio.guardar({
    id: idA, tipo: 'despacho.solicitud_creada', agregadoId: randomUUID(),
    datos: { orden: 'a' }, creadoEn: base,
  });
  await repositorio.guardar({
    id: idB, tipo: 'despacho.busqueda_iniciada', agregadoId: randomUUID(),
    datos: { orden: 'b' }, creadoEn: new Date(2_000),
  });
  await repositorio.guardar({
    id: idC, tipo: 'despacho.busqueda_iniciada', agregadoId: randomUUID(),
    datos: { orden: 'c' }, creadoEn: new Date(2_000),
  });

  // El lote respeta el orden de creación con el id como desempate.
  const primeras = await repositorio.reclamarPendientes({ lote: 2, ahora: new Date(2_000) });
  assert.deepEqual(primeras.map((evento) => evento.eventoId), [idA, idB]);
  assert.equal(primeras[0].intentos, 0);
  assert.equal(primeras[0].tipo, 'despacho.solicitud_creada');
  assert.deepEqual(primeras[0].datos, { orden: 'a' });

  await repositorio.marcarPublicada({ eventoId: idA, publicadoEn: new Date(3_000) });
  await repositorio.registrarFallo({
    eventoId: idB, error: 'PUBLICACION_FALLIDA', proximoIntentoEn: new Date(5_000),
  });

  const siguientes = await repositorio.reclamarPendientes({ lote: 10, ahora: new Date(2_000) });
  assert.deepEqual(siguientes.map((evento) => evento.eventoId), [idC]);
  await repositorio.marcarPublicada({ eventoId: idC, publicadoEn: new Date(3_000) });

  // La fallida sólo vuelve cuando llega su próximo intento, con los intentos acumulados.
  const antes = await repositorio.reclamarPendientes({ lote: 10, ahora: new Date(4_000) });
  assert.equal(antes.length, 0);
  const despues = await repositorio.reclamarPendientes({ lote: 10, ahora: new Date(5_000) });
  assert.deepEqual(despues.map((evento) => evento.eventoId), [idB]);
  assert.equal(despues[0].intentos, 1);

  assert.deepEqual(repositorio.listar().map((fila) => fila.id), [idA, idB, idC]);
  repositorio.vaciar();
  assert.equal(repositorio.listar().length, 0);
});

test('el relay marca como publicadas las entregas exitosas', async () => {
  const repositorio = crearRepositorioOutboxMemoria();
  const entregados = [];
  const publicador = crearPublicadorMemoria();
  publicador.destinatario = async (evento) => {
    entregados.push(evento);
  };

  const relay = crearRelayOutbox({
    repositorio, publicador, logger: loggerSilencioso, lote: 10, reintentoBaseMs: 500,
    reloj: () => 1_000,
  });

  for (let indice = 0; indice < 3; indice += 1) {
    await repositorio.guardar({
      id: randomUUID(),
      tipo: `despacho.oferta_emitida`,
      agregadoId: randomUUID(),
      datos: { indice },
      requestId: `req-${indice}`,
      creadoEn: new Date(indice),
    });
  }

  await relay.ejecutar();

  assert.equal(entregados.length, 3);
  assert.deepEqual(entregados.map((evento) => evento.datos), [
    { indice: 0 }, { indice: 1 }, { indice: 2 },
  ]);
  assert.equal(entregados[0].requestId, 'req-0');
  for (const fila of repositorio.listar()) {
    assert.ok(fila.publicadoEn, 'toda entrega exitosa debe quedar publicada');
    assert.equal(fila.intentos, 0);
    assert.equal(fila.error, null);
  }
});

test('una publicación fallida se reagenda con backoff exponencial acotado', async () => {
  const repositorio = crearRepositorioOutboxMemoria();
  const id = randomUUID();
  await repositorio.guardar({
    id, tipo: 'tarifas.captura', agregadoId: randomUUID(), datos: {}, creadoEn: new Date(0),
  });

  let ahoraActual = 0;
  let debeFallar = true;
  const entregas = [];
  const publicador = crearPublicadorMemoria();
  publicador.destinatario = async (evento) => {
    if (debeFallar) {
      throw new Error('broker caído');
    }
    entregas.push(evento);
  };

  const relay = crearRelayOutbox({
    repositorio, publicador, logger: loggerSilencioso, lote: 10, reintentoBaseMs: 1_000,
    reloj: () => ahoraActual,
  });

  const demoras = [];
  for (let intento = 0; intento < 7; intento += 1) {
    await relay.ejecutar();
    const [fila] = repositorio.listar();
    const demora = new Date(fila.proximoIntentoEn).getTime() - ahoraActual;
    demoras.push(demora);
    ahoraActual = new Date(fila.proximoIntentoEn).getTime();
  }
  assert.deepEqual(demoras, [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000]);
  const [fila] = repositorio.listar();
  assert.equal(fila.intentos, 7);
  assert.equal(fila.error, 'PUBLICACION_FALLIDA');

  // Con el reloj quieto el evento sigue esperando su próximo intento: la última falla lo
  // reagendó a futuro.
  await relay.ejecutar();
  assert.equal(entregas.length, 0);

  // Al vencer el plazo y con la entrega funcionando, se publica y queda marcado.
  debeFallar = false;
  ahoraActual = new Date(repositorio.listar()[0].proximoIntentoEn).getTime();
  await relay.ejecutar();
  assert.equal(entregas.length, 1);
  assert.equal(entregas[0].eventoId, id);
  assert.ok(repositorio.listar()[0].publicadoEn);
});

test('dos relays sobre el mismo repositorio en memoria no publican dos veces', async () => {
  const repositorio = crearRepositorioOutboxMemoria();
  const ids = [];
  for (let indice = 0; indice < 5; indice += 1) {
    const id = randomUUID();
    ids.push(id);
    await repositorio.guardar({
      id, tipo: 'despacho.solicitud_asignada', agregadoId: randomUUID(),
      datos: { indice }, creadoEn: new Date(indice),
    });
  }

  const entregasA = [];
  const entregasB = [];
  const crearRelayLento = (registro) => {
    const publicador = crearPublicadorMemoria();
    publicador.destinatario = async (evento) => {
      // Demora deliberada: sin el conjunto `enVuelo`, el segundo relay reclamaría las mismas
      // filas durante la espera y las publicaría dos veces.
      await new Promise((resolver) => setTimeout(resolver, 5));
      registro.push(evento.eventoId);
    };
    return crearRelayOutbox({
      repositorio, publicador, logger: loggerSilencioso, lote: 10, reloj: () => 1_000,
    });
  };

  const relayA = crearRelayLento(entregasA);
  const relayB = crearRelayLento(entregasB);
  await Promise.all([relayA.ejecutar(), relayB.ejecutar()]);

  const todas = [...entregasA, ...entregasB];
  assert.equal(todas.length, 5, 'se publicó más de una vez');
  assert.equal(new Set(todas).size, 5);
  for (const id of ids) {
    assert.ok(todas.includes(id), `falta publicar ${id}`);
  }
  for (const fila of repositorio.listar()) {
    assert.ok(fila.publicadoEn);
  }
});

test('el publicador en memoria entrega al destinatario y sólo falla si lanza', async () => {
  const publicador = crearPublicadorMemoria();
  const evento = { eventoId: randomUUID(), tipo: 'despacho.solicitud_creada' };

  // Sin destinatario asignado no hay a quién entregar: éxito inmediato.
  assert.equal(await publicador.publicar(evento), true);

  const recibidos = [];
  publicador.destinatario = async (recibido) => {
    recibidos.push(recibido);
  };
  assert.equal(await publicador.publicar(evento), true);
  assert.deepEqual(recibidos, [evento]);

  publicador.destinatario = async () => {
    throw new Error('consumidor caído');
  };
  assert.equal(await publicador.publicar(evento), false);
});

test('los repositorios en memoria encolan al outbox igual que los de PostgreSQL', async () => {
  const outbox = crearRepositorioOutboxMemoria();
  const creadoEn = new Date();

  const despacho = crearRepositorioDespachoMemoria({ outbox });
  const solicitudId = randomUUID();
  await despacho.registrarEvento(new EventoDespacho({
    id: randomUUID(),
    solicitudId,
    tipo: 'solicitud_creada',
    actorUsuarioId: null,
    datos: { motivo: 'inmediata' },
    creadoEn,
  }));

  const ordenes = crearRepositorioOrdenesMemoria({ outbox });
  const ordenId = randomUUID();
  const operacion = new OperacionPago({
    id: randomUUID(),
    ordenId,
    tipo: 'autorizacion',
    estado: 'aprobada',
    importeCentavos: 80_000,
    moneda: 'ARS',
    referencia: 'ref-prueba-memoria',
    datos: { proveedor: 'simulado' },
    ocurridoEn: creadoEn,
    actorUsuarioId: null,
  });
  await ordenes.registrarOperacion(operacion);
  // El replay idempotente no encola una segunda fila.
  await ordenes.registrarOperacion(operacion);

  const filas = outbox.listar();
  assert.equal(filas.length, 2);

  assert.equal(filas[0].tipo, 'despacho.solicitud_creada');
  assert.equal(filas[0].agregadoId, solicitudId);
  assert.deepEqual(filas[0].datos, { motivo: 'inmediata' });
  assert.equal(filas[0].requestId, null);
  assert.equal(filas[0].traceparent, null);

  assert.equal(filas[1].tipo, 'tarifas.autorizacion');
  assert.equal(filas[1].agregadoId, ordenId);
  assert.deepEqual(filas[1].datos, {
    id: operacion.id,
    ordenId,
    tipo: 'autorizacion',
    estado: 'aprobada',
    importe: 800,
    moneda: 'ARS',
    referencia: 'ref-prueba-memoria',
    ocurridoEn: creadoEn.toISOString(),
  });

  // Sin outbox inyectado los repositorios de memoria siguen funcionando como siempre.
  const sinOutbox = crearRepositorioDespachoMemoria();
  const guardado = await sinOutbox.registrarEvento(new EventoDespacho({
    id: randomUUID(), solicitudId: randomUUID(), tipo: 'solicitud_creada',
    actorUsuarioId: null, datos: {}, creadoEn,
  }));
  assert.equal(guardado.tipo, 'solicitud_creada');
});
