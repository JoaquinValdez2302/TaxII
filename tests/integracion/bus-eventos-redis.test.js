import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearBusEventosRedis } from '../../src/infra/viajes/busEventosRedis.js';

/**
 * Pub/sub de M6 sobre Redis (ADR 12, decisión 1). Dos instancias del bus comparten el mismo
 * Redis con pares de clientes distintos: publicar en una llega al suscriptor local y al de la
 * otra. Requiere `REDIS_URL`; sin esa variable se omiten. El paquete `redis` se importa
 * dinámicamente para no pagar su carga cuando las pruebas se omiten.
 */
const REDIS_URL = process.env.REDIS_URL;
let disponible = false;
let crearClienteRedis = null;
const clientesAbiertos = new Set();

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

function hastaQue(condicion, mensaje = 'condición no alcanzada a tiempo') {
  return new Promise((resolver, rechazar) => {
    const inicio = Date.now();
    (function sondear() {
      if (condicion()) {
        resolver();
        return;
      }
      if (Date.now() - inicio > 3_000) {
        rechazar(new Error(mensaje));
        return;
      }
      setTimeout(sondear, 10);
    }());
  });
}

before(async () => {
  if (!REDIS_URL) return;
  try {
    const modulo = await import('redis');
    crearClienteRedis = modulo.createClient ?? modulo.default?.createClient;
    const cliente = crearClienteRedis({ url: REDIS_URL });
    await cliente.connect();
    await cliente.flushDb();
    await cliente.quit();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas bus de eventos/Redis omitidas: ${error.message}`);
  }
});

after(async () => {
  for (const cliente of clientesAbiertos) {
    await cliente.quit().catch(() => {});
  }
});

async function crearBus() {
  const publicador = crearClienteRedis({ url: REDIS_URL });
  const suscriptor = crearClienteRedis({ url: REDIS_URL });
  clientesAbiertos.add(publicador);
  clientesAbiertos.add(suscriptor);
  await Promise.all([publicador.connect(), suscriptor.connect()]);
  const bus = crearBusEventosRedis({
    clientePublicador: publicador, clienteSuscriptor: suscriptor, logger: null,
  });
  await bus.iniciar();
  return { bus, publicador, suscriptor };
}

test('Redis: un evento publicado en una instancia llega a la otra y a los suscriptores locales', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  const a = await crearBus();
  const b = await crearBus();
  const viajeId = randomUUID();
  const evento = { tipo: 'viaje_iniciado', viajeId, datos: { origen: 'Prueba' } };

  const recibidosA = [];
  const recibidosB = [];
  const quitarB = b.bus.suscribir(viajeId, (recibido) => recibidosB.push(recibido));
  a.bus.suscribir(viajeId, (recibido) => recibidosA.push(recibido));

  a.bus.publicar(viajeId, evento);
  await hastaQue(() => recibidosA.length === 1 && recibidosB.length === 1);
  assert.deepEqual(recibidosA[0], evento);
  assert.deepEqual(recibidosB[0], evento);

  quitarB();
  await a.bus.cerrar();
  await b.bus.cerrar();
});

test('Redis: el canal se filtra por viaje y cancelar la suscripción detiene la entrega', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  const a = await crearBus();
  const b = await crearBus();
  const viajeId = randomUUID();
  const otroId = randomUUID();

  const recibidos = [];
  const quitar = b.bus.suscribir(viajeId, (evento) => recibidos.push(evento));

  // Un viaje distinto viaja por otro canal y no se entrega.
  a.bus.publicar(otroId, { tipo: 'viaje_iniciado', viajeId: otroId });
  await dormir(200);
  assert.equal(recibidos.length, 0);

  a.bus.publicar(viajeId, { tipo: 'viaje_iniciado', viajeId });
  await hastaQue(() => recibidos.length === 1);
  assert.equal(recibidos[0].viajeId, viajeId);

  quitar();
  a.bus.publicar(viajeId, { tipo: 'viaje_finalizado', viajeId });
  await dormir(200);
  assert.equal(recibidos.length, 1);

  await a.bus.cerrar();
  await b.bus.cerrar();
});

test('Redis: cerrar cierra ambas conexiones y detiene la entrega', async (t) => {
  if (!disponible) return t.skip('REDIS_URL no disponible');
  const a = await crearBus();
  const b = await crearBus();
  const viajeId = randomUUID();

  const recibidos = [];
  a.bus.suscribir(viajeId, (evento) => recibidos.push(evento));

  await a.bus.cerrar();
  assert.equal(a.publicador.isOpen, false);
  assert.equal(a.suscriptor.isOpen, false);

  b.bus.publicar(viajeId, { tipo: 'viaje_finalizado', viajeId });
  await dormir(200);
  assert.equal(recibidos.length, 0);

  // Cerrar dos veces no lanza.
  await a.bus.cerrar();
  await b.bus.cerrar();
});
