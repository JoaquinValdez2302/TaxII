import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPublicadorRabbit } from '../../src/infra/mensajeria/publicadorRabbit.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba RabbitMQ. */ }

/**
 * Contrato del publicador contra un RabbitMQ real (ADR 12, decisión 2): el exchange es
 * `topic` y durable, la routing key es el `tipo` del evento, el `messageId` es el `eventoId`
 * y el cuerpo lleva la forma del contrato del mensaje. Sin `RABBITMQ_URL` se omite.
 */

const RABBITMQ_URL = process.env.RABBITMQ_URL;

let disponible = false;
const conexionesAbiertas = [];
const canalesAbiertos = [];

async function conectar() {
  const modulo = await import('amqplib');
  const conectarAmqp = modulo.connect ?? modulo.default.connect;
  return conectarAmqp(RABBITMQ_URL);
}

async function recolectar(canal, cola, cantidad, plazoMs = 5_000) {
  const inicio = Date.now();
  const mensajes = [];
  while (mensajes.length < cantidad && Date.now() - inicio < plazoMs) {
    const mensaje = await canal.get(cola, { noAck: true });
    if (mensaje) {
      mensajes.push(mensaje);
    } else {
      await new Promise((resolver) => setTimeout(resolver, 50));
    }
  }
  return mensajes;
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
    console.error(`Pruebas de RabbitMQ omitidas: ${error.message}`);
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

test('publica al exchange y el mensaje llega con el contrato del outbox', async (t) => {
  if (!disponible) return t.skip('RABBITMQ_URL no disponible');

  const exchange = `taxii.test.outbox-${randomUUID()}`;
  const avisos = [];
  const logger = { warn: (mensaje, campos) => avisos.push({ mensaje, campos }) };
  const publicador = crearPublicadorRabbit({ url: RABBITMQ_URL, exchange, logger });
  assert.equal(await publicador.iniciar(), true);

  // La cola de consumo se declara y se liga ANTES de publicar: un exchange topic sólo
  // enruta a las colas que ya estaban ligadas cuando el mensaje se publicó.
  const conexion = await conectar();
  conexionesAbiertas.push(conexion);
  const canal = await conexion.createChannel();
  canalesAbiertos.push(canal);
  await canal.assertExchange(exchange, 'topic', { durable: true });
  const cola = await canal.assertQueue('', { exclusive: true, autoDelete: true });
  await canal.bindQueue(cola.queue, exchange, '#');

  const eventoId = randomUUID();
  const agregadoId = randomUUID();
  const traceparent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const resultados = [
    await publicador.publicar({
      eventoId,
      tipo: 'despacho.solicitud_asignada',
      agregadoId,
      datos: { conductorUsuarioId: randomUUID() },
      requestId: 'req-rabbit-1',
      traceparent,
    }),
    await publicador.publicar({
      eventoId: randomUUID(),
      tipo: 'tarifas.captura',
      agregadoId: randomUUID(),
      datos: { importe: 800 },
      requestId: null,
      traceparent: null,
    }),
    await publicador.publicar({
      eventoId: randomUUID(),
      tipo: 'tarifas.reintegro',
      agregadoId: randomUUID(),
      datos: {},
      requestId: 'req-rabbit-2',
      traceparent: null,
    }),
  ];
  assert.deepEqual(resultados, [true, true, true]);
  assert.equal(avisos.length, 0);

  const mensajes = await recolectar(canal, cola.queue, 3);
  assert.equal(mensajes.length, 3, 'no llegaron los tres mensajes al exchange');

  const asignado = mensajes.find((mensaje) => mensaje.properties.messageId === eventoId);
  assert.ok(asignado, 'falta el mensaje de despacho.solicitud_asignada');
  assert.equal(asignado.fields.routingKey, 'despacho.solicitud_asignada');
  assert.equal(asignado.properties.messageId, eventoId);
  assert.equal(asignado.properties.headers.traceparent, traceparent);

  const cuerpo = JSON.parse(asignado.content.toString());
  assert.equal(cuerpo.eventoId, eventoId);
  assert.equal(cuerpo.tipo, 'despacho.solicitud_asignada');
  assert.equal(cuerpo.modulo, 'despacho');
  assert.equal(cuerpo.agregadoId, agregadoId);
  assert.deepEqual(cuerpo.datos, { conductorUsuarioId: cuerpo.datos.conductorUsuarioId });
  assert.equal(cuerpo.requestId, 'req-rabbit-1');
  assert.ok(cuerpo.publicadoEn, 'falta el instante de publicación');
  assert.ok(!Number.isNaN(Date.parse(cuerpo.publicadoEn)));

  const captura = mensajes.find((mensaje) => mensaje.fields.routingKey === 'tarifas.captura');
  assert.ok(captura);
  assert.equal(captura.properties.headers.traceparent, undefined,
    'sin traceparent el encabezado no debe existir');
  const cuerpoCaptura = JSON.parse(captura.content.toString());
  assert.equal(cuerpoCaptura.modulo, 'tarifas');
  assert.deepEqual(cuerpoCaptura.datos, { importe: 800 });
  assert.equal(cuerpoCaptura.requestId, null);

  const reintegro = mensajes.find((mensaje) => mensaje.fields.routingKey === 'tarifas.reintegro');
  assert.ok(reintegro);
  assert.equal(JSON.parse(reintegro.content.toString()).requestId, 'req-rabbit-2');

  await canal.deleteExchange(exchange);
  await publicador.cerrar();
  await publicador.cerrar(); // el cierre es idempotente
});

test('devuelve false ante un broker inaccesible y después de cerrar', async (t) => {
  if (!disponible) return t.skip('RABBITMQ_URL no disponible');

  const avisos = [];
  const logger = { warn: (mensaje, campos) => avisos.push({ mensaje, campos }) };
  const inaccesible = crearPublicadorRabbit({
    url: 'amqp://127.0.0.1:1',
    exchange: 'taxii.test.inaccesible',
    logger,
  });

  // El puerto 1 no escucha: la conexión se rehúsa y `publicar` devuelve false sin lanzar.
  const resultado = await inaccesible.publicar({
    eventoId: randomUUID(),
    tipo: 'despacho.solicitud_creada',
    agregadoId: randomUUID(),
    datos: { secreto: 'no debe aparecer en logs' },
    requestId: 'req-inaccesible',
  });
  assert.equal(resultado, false);
  assert.ok(avisos.some((aviso) => aviso.mensaje === 'publicación de evento falló'));
  for (const aviso of avisos) {
    assert.ok(aviso.campos.eventoId, 'el aviso lleva el eventoId');
    assert.equal(JSON.stringify(aviso.campos).includes('secreto'), false,
      'el aviso nunca lleva los datos del mensaje');
  }
  await inaccesible.cerrar();

  // Un publicador cerrado no vuelve a intentarlo.
  const cerrado = crearPublicadorRabbit({
    url: RABBITMQ_URL, exchange: 'taxii.test.cerrado', logger,
  });
  assert.equal(await cerrado.iniciar(), true);
  await cerrado.cerrar();
  const trasCierre = await cerrado.publicar({
    eventoId: randomUUID(),
    tipo: 'despacho.solicitud_creada',
    agregadoId: randomUUID(),
    datos: {},
  });
  assert.equal(trasCierre, false);
});
