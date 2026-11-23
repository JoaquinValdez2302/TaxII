import { context, trace } from '@opentelemetry/api';
import { registrarJob } from '../observabilidad/metricas.js';
import { marcarErrorEnSpan } from '../observabilidad/spanErrores.js';

/**
 * Trabajo periódico de reintentos de M8 (ADR 13, decisión 3), con el patrón de los trabajos
 * existentes (`vencimientosDespacho`, `relayOutbox`): single-flight con `ejecutando`, tramo
 * de OpenTelemetry, métrica `registrarJob` e intervalo con `unref()`. Cada pasada le pide al
 * servicio las notificaciones vencidas para reintentar; el servicio maneja los errores por
 * fila, de modo que la pasada no lanza.
 */
export function crearReintentosNotificaciones({
  servicio,
  logger,
  intervaloMs = 30_000,
  lote = 100,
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
    const span = tracer.startSpan('taxii.job.notificaciones.reintentos', {
      attributes: { 'taxii.job': 'notificaciones.reintentos' },
    });
    let resultado = 'ok';

    try {
      await context.with(trace.setSpan(context.active(), span), async () => {
        const resumen = await servicio.reintentarPendientes({ limite: lote });
        span.setAttribute('taxii.notificaciones.reintentados', resumen.reintentados);
        if (resumen.reintentados > 0) {
          logger.info('reintentos de notificaciones procesados', resumen);
        }
      });
    } catch (error) {
      resultado = 'error';
      marcarErrorEnSpan(span, error);
      logger.warn('la pasada de reintentos de notificaciones falló', { error: error.message });
    } finally {
      ejecutando = false;
      span.setAttribute('taxii.result', resultado);
      span.end();
      registrarJob({
        nombre: 'notificaciones.reintentos',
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
