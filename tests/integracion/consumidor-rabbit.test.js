import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearConsumidorRabbit } from '../../src/infra/mensajeria/consumidorRabbit.js';
import { crearPublicadorRabbit } from '../../src/infra/mensajeria/publicadorRabbit.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba RabbitMQ. */ }

/**
 * Contrato del consumidor M8 contra un RabbitMQ real (ADR 12, decisión 2): entrega y ack
 * tras procesar, reencolado (`nack` con requeue) cuando el procesador lanza, y rechazo hacia
 * la DLQ al agotar los reintentos. Sin `RABBITMQ_URL` se omite.
 */

const RABBITMQ_URL = process.env.RABBITMQ_URL;

let disponible = false;
const conexionesAbiertas = [];
const canalesAbiertos = [];

const loggerSilencioso = {
  debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
};

async function conectar() {
  const modulo = await import('amqplib');
  const conectarAmqp = modulo.connect ?? modulo.default.connect;
  const conexion = await conectarAmqp(RABBITMQ_URL);
  conexionesAbiertas.push(conexion);
  return conexion;
}

async function esperarHasta(condicion, plazoMs = 5_000) {
  const inicio = Date.now();
  for (;;) {
    if (await condicion()) {
      return true;
    }
    if (Date.now() - inicio >= plazoMs) {
      return false;
    }
    await new Promise((resolver) => setTimeout(resolver, 50));
  }
}

before(async () => {
  if (!RABBITMQ_URL) return;
  try {
    const conexion = await Promise.race([
      conectar(),
      new Promise((_, rechazar) => setTimeout(
        () => rechazar(new Error('timeout de conexión con RabbitMQ')),
        3_000,
      )),
    ]);
    await conexion.close();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas del consumidor RabbitMQ omitidas: ${error.message}`);
  }
});

after(async () => {
  for (const canal of canalesAbiertos.splice(0)) {
    await canal.close().catch(() => {});
  }
  for (const conexion of conexionesAbiertas.splice(0)) {
    await conexion.close().catch(() => {});
  }
});

test('entrega el evento, procesa y confirma con ack', async (t) => {
  if (!disponible) return t.skip('RABBITMQ_URL no disponible');

  const exchange = `taxii.test.m8ex-${randomUUID()}`;
  const queue = `taxii.test.m8.cola-${randomUUID()}`;
  const procesados = [];

  const consumidor = crearConsumidorRabbit({
    url: RABBITMQ_URL,
    exchange,
    queue,
    procesador: async (evento) => {
      procesados.push(evento);
    },
    logger: loggerSilencioso,
    prefetch: 5,
  });
  assert.equal(await consumidor.iniciar(), true);

  const publicador = crearPublicadorRabbit({ url: RABBITMQ_URL, exchange, logger: loggerSilencioso });
  assert.equal(await publicador.iniciar(), true);

  const eventoId = randomUUID();
  assert.equal(await publicador.publicar({
    eventoId,
    tipo: 'viajes.viaje_creado',
    agregadoId: randomUUID(),
    datos: { viajeId: randomUUID() },
    requestId: 'req-m8-rabbit',
  }), true);

  assert.ok(await esperarHasta(() => procesados.length === 1),
    'el evento no llegó al procesador dentro del plazo');
  assert.equal(procesados[0].eventoId, eventoId);
  assert.equal(procesados[0].tipo, 'viajes.viaje_creado');
  assert.equal(procesados[0].requestId, 'req-m8-rabbit');

  // El ack se confirma después de procesar: la cola queda vacía.
  const conexion = await conectar();
  const canal = await conexion.createChannel();
  canalesAbiertos.push(canal);
  assert.ok(await esperarHasta(async () => (await canal.checkQueue(queue)).messageCount === 0),
    'la cola debió vaciarse tras el ack');

  await consumidor.cerrar();
  await publicador.cerrar();
  await canal.deleteQueue(queue);
  await canal.deleteQueue(`${queue}.dlq`);
  await canal.deleteExchange(exchange);
});

test('un procesador que lanza reencola el mensaje con nack y requeue', async (t) => {
  if (!disponible) return t.skip('RABBITMQ_URL no disponible');

  const exchange = `taxii.test.m8ex-${randomUUID()}`;
  const queue = `taxii.test.m8.cola-${randomUUID()}`;
  const entregas = [];

  const consumidor = crearConsumidorRabbit({
    url: RABBITMQ_URL,
    exchange,
    queue,
    procesador: async (evento) => {
      entregas.push(evento.eventoId);
      throw new Error('fallo simulado del procesador');
    },
    logger: loggerSilencioso,
  });
  assert.equal(await consumidor.iniciar(), true);

  const publicador = crearPublicadorRabbit({ url: RABBITMQ_URL, exchange, logger: loggerSilencioso });
  await publicador.iniciar();

  await publicador.publicar({
    eventoId: randomUUID(),
    tipo: 'despacho.solicitud_asignada',
    agregadoId: randomUUID(),
    datos: {},
  });

  // Sin x-death el consumidor reencola: el mismo evento se entrega más de una vez.
  assert.ok(await esperarHasta(() => entregas.length >= 2),
    'el mensaje debió reencolarse y redeliberarse');

  await consumidor.detener();
  await consumidor.cerrar();
  await publicador.cerrar();

  const conexion = await conectar();
  const canal = await conexion.createChannel();
  canalesAbiertos.push(canal);
  await canal.purgeQueue(queue);
  await canal.deleteQueue(queue);
  await canal.deleteQueue(`${queue}.dlq`);
  await canal.deleteExchange(exchange);
});

test('tras cinco fallos de procesamiento el mensaje se rechaza hacia la DLQ', async (t) => {
  if (!disponible) return t.skip('RABBITMQ_URL no disponible');

  const exchange = `taxii.test.m8ex-${randomUUID()}`;
  const queue = `taxii.test.m8.cola-${randomUUID()}`;
  const entregas = [];

  const consumidor = crearConsumidorRabbit({
    url: RABBITMQ_URL,
    exchange,
    queue,
    procesador: async (evento) => {
      entregas.push(evento.eventoId);
      throw new Error('fallo simulado del procesador');
    },
    logger: loggerSilencioso,
  });
  assert.equal(await consumidor.iniciar(), true);

  const publicador = crearPublicadorRabbit({ url: RABBITMQ_URL, exchange, logger: loggerSilencioso });
  await publicador.iniciar();

  const eventoId = randomUUID();
  await publicador.publicar({
    eventoId,
    tipo: 'tarifas.captura',
    agregadoId: randomUUID(),
    datos: {},
  });

  // Tras el máximo de reintentos el consumidor rechaza sin requeue: el broker hace
  // dead-lettering y el mensaje termina en la DLQ, con su entrada `x-death` agregada.
  let mensajeMuerto = null;
  const conexion = await conectar();
  const canal = await conexion.createChannel();
  canalesAbiertos.push(canal);
  assert.ok(await esperarHasta(async () => {
    mensajeMuerto = await canal.get(`${queue}.dlq`, { noAck: true });
    return Boolean(mensajeMuerto);
  }, 10_000), 'el mensaje no llegó a la DLQ dentro del plazo');

  assert.equal(mensajeMuerto.properties.messageId, eventoId);
  assert.ok(entregas.length >= 5, `se esperaban al menos 5 entregas, hubo ${entregas.length}`);
  const muertes = mensajeMuerto.properties.headers?.['x-death'];
  assert.ok(Array.isArray(muertes) && muertes.length >= 1,
    'el rechazo quedó registrado en x-death por el broker');

  await consumidor.cerrar();
  await publicador.cerrar();
  await canal.deleteQueue(queue);
  await canal.deleteQueue(`${queue}.dlq`);
  await canal.deleteExchange(exchange);
});
