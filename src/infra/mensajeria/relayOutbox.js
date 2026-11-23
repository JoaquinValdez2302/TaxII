import { context, trace } from '@opentelemetry/api';
import { registrarJob } from '../observabilidad/metricas.js';
import { marcarErrorEnSpan } from '../observabilidad/spanErrores.js';

const REINTENTO_MAXIMO_MS = 60_000;

/**
 * Relay periódico del outbox (ADR 12, decisión 2), con el patrón de los trabajos existentes
 * (`vencimientosDespacho`): single-flight con `ejecutando`, tramo de OpenTelemetry, métrica
 * `registrarJob` e intervalo con `unref()`. Cada pasada reclama un lote con
 * `FOR UPDATE SKIP LOCKED`, publica cada evento y lo marca o reagenda con backoff acotado:
 * `min(reintentoBaseMs * 2^intentos, 60000)`. Una pasada nunca lanza: el error se registra y
 * el trabajo se detiene hasta la próxima ejecución.
 *
 * `reloj` devuelve milisegundos desde la época (inyectable para las pruebas).
 */
export function crearRelayOutbox({
  repositorio,
  publicador,
  logger,
  intervaloMs = 1_000,
  lote = 100,
  reintentoBaseMs = 1_000,
  reloj = Date.now,
}) {
  let temporizador = null;
  let ejecutando = false;
  const tracer = trace.getTracer('taxii');

  async function ejecutar() {
    if (ejecutando) {
      return;
    }
    ejecutando = true;
    const inicio = Date.now();
    const span = tracer.startSpan('taxii.job.outbox.publicacion', {
      attributes: { 'taxii.job': 'outbox.publicacion' },
    });
    let resultado = 'ok';

    try {
      await context.with(trace.setSpan(context.active(), span), async () => {
        const ahoraMs = reloj();
        const pendientes = await repositorio.reclamarPendientes({
          lote,
          ahora: new Date(ahoraMs),
        });

        let publicados = 0;
        let fallidos = 0;
        for (const evento of pendientes) {
          const entregado = await publicador.publicar(evento);
          if (entregado) {
            await repositorio.marcarPublicada({
              eventoId: evento.eventoId,
              publicadoEn: new Date(reloj()),
            });
            publicados += 1;
          } else {
            const reintentos = evento.intentos ?? 0;
            const demora = Math.min(
              reintentoBaseMs * (2 ** reintentos),
              REINTENTO_MAXIMO_MS,
            );
            await repositorio.registrarFallo({
              eventoId: evento.eventoId,
              error: 'PUBLICACION_FALLIDA',
              proximoIntentoEn: new Date(ahoraMs + demora),
            });
            logger.warn('publicación de evento del outbox falló', {
              eventoId: evento.eventoId,
              tipo: evento.tipo,
              agregadoId: evento.agregadoId,
            });
            fallidos += 1;
          }
        }

        span.setAttribute('taxii.outbox.publicados', publicados);
        span.setAttribute('taxii.outbox.fallidos', fallidos);
        if (pendientes.length > 0) {
          logger.info('relay del outbox procesado', { publicados, fallidos });
        }
      });
    } catch (error) {
      resultado = 'error';
      marcarErrorEnSpan(span, error);
      logger.warn('el relay del outbox falló', { error: error.message });
    } finally {
      ejecutando = false;
      span.setAttribute('taxii.result', resultado);
      span.end();
      registrarJob({
        nombre: 'outbox.publicacion',
        duracionSegundos: (Date.now() - inicio) / 1000,
        resultado,
      });
    }
  }

  return {
    ejecutar,

    iniciar() {
      if (temporizador) {
        return;
      }
      temporizador = setInterval(ejecutar, intervaloMs);
      temporizador.unref();
    },

    detener() {
      if (temporizador) {
        clearInterval(temporizador);
        temporizador = null;
      }
    },
  };
}
