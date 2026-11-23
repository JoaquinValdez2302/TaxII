/**
 * Consumidor de eventos de M8 sobre RabbitMQ (ADR 12, decisión 2). Declara el exchange
 * `topic` durable, una cola durable con cola de mensajes muertos (`<queue>.dlq`) y consume
 * con `noAck: false` y `prefetch`.
 *
 * Reconocimiento (ack) sólo después de persistir el efecto: si `procesador` lanza, el mensaje
 * se reencola (`nack` con requeue) hasta cinco fallos y entonces se rechaza hacia la DLQ.
 * RabbitMQ reescribe el encabezado `x-death` de los mensajes publicados por clientes (sólo lo
 * agrega él al hacer dead-lettering), así que la fuente del conteo de reintentos es un
 * contador local por `messageId`, reforzado con las entradas `x-death` reales cuando el
 * mensaje ya pasó por un ciclo de dead-lettering.
 *
 * Los logs registran `eventoId` y `tipo` únicamente (ADR 12, decisión 4): nunca el cuerpo.
 * El módulo `amqplib` se importa dinámicamente para que el modo memoria no cargue la
 * dependencia de red.
 */
export function crearConsumidorRabbit({
  url,
  exchange,
  queue,
  procesador,
  logger,
  prefetch = 10,
}) {
  const REINTENTOS_MAXIMOS = 5;

  let conexion = null;
  let canal = null;
  let etiquetaConsumidor = null;
  let iniciado = false;
  /** Fallos acumulados por `messageId` entre redeliveries; se limpia al confirmar. */
  const fallosPorMensaje = new Map();

  async function asegurarCanal() {
    if (canal) {
      return canal;
    }
    const modulo = await import('amqplib');
    const conectar = modulo.connect ?? modulo.default.connect;
    conexion = await conectar(url);
    conexion.on('error', (error) => {
      logger.warn('error en la conexión del consumidor RabbitMQ', { error: error.message });
    });
    conexion.on('close', () => {
      conexion = null;
      canal = null;
      etiquetaConsumidor = null;
      iniciado = false;
    });

    canal = await conexion.createChannel();
    canal.on('error', (error) => {
      logger.warn('error en el canal del consumidor RabbitMQ', { error: error.message });
    });
    canal.on('close', () => {
      canal = null;
      etiquetaConsumidor = null;
    });

    await canal.assertExchange(exchange, 'topic', { durable: true });
    await canal.assertQueue(queue, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': `${queue}.dlq`,
      },
    });
    await canal.assertQueue(`${queue}.dlq`, { durable: true });
    await canal.bindQueue(queue, exchange, '#');
    await canal.prefetch(prefetch);
    return canal;
  }

  async function manejarMensaje(mensaje) {
    const messageId = mensaje.properties?.messageId ?? null;
    let evento;
    try {
      evento = JSON.parse(mensaje.content.toString());
    } catch (error) {
      logger.warn('mensaje del consumidor no es JSON válido', { error: error.message });
      // Un cuerpo inválido no se arregla reintentando: va directo a la DLQ.
      canal.nack(mensaje, false, false);
      return;
    }

    try {
      await procesador(evento);
      canal.ack(mensaje);
      if (messageId) {
        fallosPorMensaje.delete(messageId);
      }
    } catch (error) {
      logger.warn('procesamiento de evento falló', {
        eventoId: evento?.eventoId ?? null,
        tipo: evento?.tipo ?? null,
        error: error.message,
      });
      const muertes = mensaje.properties?.headers?.['x-death'];
      const muertesDelBroker = Array.isArray(muertes) ? muertes.length : 0;
      const fallos = messageId
        ? (fallosPorMensaje.get(messageId) ?? 0) + 1
        : muertesDelBroker;
      if (messageId) {
        fallosPorMensaje.set(messageId, fallos);
      }
      if (fallos + muertesDelBroker >= REINTENTOS_MAXIMOS) {
        if (messageId) {
          fallosPorMensaje.delete(messageId);
        }
        canal.nack(mensaje, false, false);
      } else {
        canal.nack(mensaje, false, true);
      }
    }
  }

  /** Cancela la suscripción; la conexión queda abierta. Idempotente. */
  async function detener() {
    if (canal && etiquetaConsumidor) {
      await canal.cancel(etiquetaConsumidor).catch(() => {});
    }
    etiquetaConsumidor = null;
    iniciado = false;
  }

  return {
    /** Conexión anticipada. No lanza: devuelve `false` si el broker no responde. */
    async iniciar() {
      if (iniciado) {
        return true;
      }
      try {
        const canalActivo = await asegurarCanal();
        const { consumerTag } = await canalActivo.consume(queue, manejarMensaje, { noAck: false });
        etiquetaConsumidor = consumerTag;
        iniciado = true;
        return true;
      } catch (error) {
        logger.warn('no se pudo iniciar el consumidor RabbitMQ', { error: error.message });
        return false;
      }
    },

    detener,

    /** Cierra canal y conexión. Idempotente. */
    async cerrar() {
      await detener();
      const canalActivo = canal;
      const conexionActiva = conexion;
      canal = null;
      conexion = null;
      if (canalActivo) {
        await canalActivo.close().catch(() => {});
      }
      if (conexionActiva) {
        await conexionActiva.close().catch(() => {});
      }
    },
  };
}
