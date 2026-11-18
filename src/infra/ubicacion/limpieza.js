import { context, trace } from '@opentelemetry/api';
import { registrarJob } from '../observabilidad/metricas.js';
import { marcarErrorEnSpan } from '../observabilidad/spanErrores.js';

const MILISEGUNDOS_POR_DIA = 86_400_000;

export function crearLimpiezaUbicacion({
  repositorio,
  reloj,
  configuracion,
  intervaloMs = 60_000,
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
    const span = tracer.startSpan('taxii.job.ubicacion.limpieza', {
      attributes: { 'taxii.job': 'ubicacion.limpieza' },
    });
    let resultado = 'ok';

    try {
      await context.with(trace.setSpan(context.active(), span), async () => {
        const ahora = reloj.ahora().getTime();
        const expiradas = await repositorio.limpiarExpiradas({
          hasta: new Date(ahora - configuracion.ttlMs),
        });
        const podadas = await repositorio.podarHistorial({
          hasta: new Date(ahora - configuracion.retencionDias * MILISEGUNDOS_POR_DIA),
        });
        span.setAttribute('taxii.location.expired', expiradas);
        span.setAttribute('taxii.location.pruned', podadas);
        if (expiradas > 0 || podadas > 0) {
          logger.info('limpieza de ubicaciones ejecutada', { expiradas, podadas });
        }
      });
    } catch (error) {
      resultado = 'error';
      marcarErrorEnSpan(span, error);
      logger.warn('limpieza de ubicaciones falló', { error: error.message });
    } finally {
      ejecutando = false;
      span.setAttribute('taxii.result', resultado);
      span.end();
      registrarJob({
        nombre: 'ubicacion.limpieza',
        duracionSegundos: (Date.now() - inicio) / 1000,
        resultado,
      });
    }
  }

  return {
    iniciar() {
      if (temporizador) {
        return;
      }
      ejecutar().catch(() => {});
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
