import { context, trace } from '@opentelemetry/api';
import { registrarJob } from '../observabilidad/metricas.js';
import { marcarErrorEnSpan } from '../observabilidad/spanErrores.js';

/**
 * Tarea periódica de M5. El vencimiento de las ofertas debe ocurrir con independencia de
 * que el conductor tenga la aplicación abierta (RF-5.4), y la búsqueda debe cerrarse sola
 * cuando se agota la ventana sin candidatos (RF-5.8).
 */
export function crearVencimientosDespacho({
  casos,
  intervaloMs = 5_000,
  logger,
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
    const span = tracer.startSpan('taxii.job.despacho.vencimientos', {
      attributes: { 'taxii.job': 'despacho.vencimientos' },
    });
    let resultado = 'ok';

    try {
      await context.with(trace.setSpan(context.active(), span), async () => {
        const resumen = await casos.procesarVencimientos();
        span.setAttribute('taxii.dispatch.expired_offers', resumen.ofertasVencidas);
        span.setAttribute('taxii.dispatch.closed_searches', resumen.busquedasCerradas);
        span.setAttribute('taxii.dispatch.reoffered_searches', resumen.solicitudesReofertadas);

        const huboTrabajo = resumen.ofertasVencidas > 0 ||
          resumen.busquedasCerradas > 0 ||
          resumen.solicitudesReofertadas > 0;
        if (huboTrabajo) {
          logger.info('vencimientos de despacho procesados', resumen);
        }
      });
    } catch (error) {
      resultado = 'error';
      marcarErrorEnSpan(span, error);
      logger.warn('procesamiento de vencimientos falló', { error: error.message });
    } finally {
      ejecutando = false;
      span.setAttribute('taxii.result', resultado);
      span.end();
      registrarJob({
        nombre: 'despacho.vencimientos',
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
