/**
 * Publicador de eventos del outbox hacia RabbitMQ (ADR 12, decisión 2).
 *
 * `publicar` devuelve una promesa de booleano y jamás lanza: ante cualquier error registra
 * un aviso con `tipo` y `eventoId` (nunca con `datos`) y devuelve `false`, de modo que el
 * relay reintente con backoff. La conexión es perezosa y se reutiliza: `iniciar()` la abre
 * con anticipación, `cerrar()` cierra canal y conexión de forma idempotente y deja al
 * publicador inutilizable hasta un nuevo `iniciar()`.
 *
 * El módulo `amqplib` se importa dinámicamente para que el modo memoria (`npm run
 * dev:memoria`) no cargue la dependencia de red.
 */
export function crearPublicadorRabbit({ url, exchange, logger }) {
  let conexion = null;
  let canal = null;
  let promesaCanal = null;
  let cerrada = false;

  async function asegurarCanal() {
    if (canal) {
      return canal;
    }
    if (promesaCanal) {
      return promesaCanal;
    }

    promesaCanal = (async () => {
      if (!conexion) {
        const modulo = await import('amqplib');
        const conectar = modulo.connect ?? modulo.default.connect;
        conexion = await conectar(url);
        // Sin estos manejadores, un corte del broker derriba el proceso con un evento
        // `error` sin escuchar. La reconexión queda a cargo del siguiente `publicar`.
        conexion.on('error', (error) => {
          logger.warn('error en la conexión con RabbitMQ', { error: error.message });
        });
        conexion.on('close', () => {
          conexion = null;
          canal = null;
        });
      }

      canal = await conexion.createChannel();
      canal.on('error', (error) => {
        logger.warn('error en el canal de RabbitMQ', { error: error.message });
      });
      canal.on('close', () => {
        canal = null;
      });
      await canal.assertExchange(exchange, 'topic', { durable: true });
      return canal;
    })().catch((error) => {
      // Estado a medias: se limpia para que el próximo intento arranque de cero.
      promesaCanal = null;
      conexion = null;
      canal = null;
      throw error;
    });

    return promesaCanal;
  }

  return {
    /**
     * Conexión anticipada. No lanza: si el broker no responde se registra el aviso y la
     * recuperación queda para el siguiente `publicar` (el API no depende de RabbitMQ).
     * Devuelve `true` si quedó conectado.
     */
    async iniciar() {
      cerrada = false;
      try {
        await asegurarCanal();
        return true;
      } catch (error) {
        logger.warn('no se pudo conectar con RabbitMQ', { error: error.message });
        return false;
      }
    },

    async cerrar() {
      cerrada = true;
      promesaCanal = null;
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

    async publicar(evento) {
      if (cerrada) {
        logger.warn('publicación omitida: el publicador está cerrado', {
          tipo: evento?.tipo,
          eventoId: evento?.eventoId,
        });
        return false;
      }

      try {
        const canalActivo = await asegurarCanal();
        const separador = evento.tipo.indexOf('.');
        const modulo = separador === -1 ? evento.tipo : evento.tipo.slice(0, separador);
        const cuerpo = JSON.stringify({
          eventoId: evento.eventoId,
          tipo: evento.tipo,
          modulo,
          agregadoId: evento.agregadoId,
          datos: evento.datos ?? {},
          requestId: evento.requestId ?? null,
          publicadoEn: new Date().toISOString(),
        });
        const cabeceras = {};
        if (evento.traceparent) {
          cabeceras.traceparent = evento.traceparent;
        }
        const entregado = canalActivo.publish(exchange, evento.tipo, Buffer.from(cuerpo), {
          persistent: true,
          messageId: evento.eventoId,
          headers: cabeceras,
        });
        return entregado !== false;
      } catch {
        // El canal pudo quedar muerto a medias: se descarta para que el próximo intento
        // reconecte desde cero.
        canal = null;
        logger.warn('publicación de evento falló', {
          tipo: evento?.tipo,
          eventoId: evento?.eventoId,
        });
        return false;
      }
    },
  };
}
