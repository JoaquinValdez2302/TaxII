import { trace } from '@opentelemetry/api';
import { cargarEntorno } from './config/entorno.js';
import { crearAplicacion } from './composicion.js';
import { logger } from './infra/observabilidad/logger.js';
import { marcarErrorEnSpan } from './infra/observabilidad/spanErrores.js';
import { detenerTelemetria, telemetriaHabilitada } from './infra/observabilidad/cicloTelemetria.js';

let entorno;
try {
  entorno = cargarEntorno();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const aplicacion = await crearAplicacion({ entorno });
const servidor = aplicacion.app.listen(entorno.PORT, () => {
  logger.info('servidor iniciado', {
    puerto: entorno.PORT,
    entorno: entorno.NODE_ENV,
    persistencia: entorno.PERSISTENCIA,
    telemetria: telemetriaHabilitada(),
  });
});

aplicacion.limpiezaUbicacion.iniciar();
aplicacion.vencimientosDespacho.iniciar();

// M8 y mensajería (ADR 12): el bus de eventos por Redis se suscribe al canal de viajes,
// los relays drenan el outbox y el consumidor procesa los eventos. Todo falla suave: si el
// broker no responde, el outbox acumula y el API sigue funcionando; /ready lo reporta.
await aplicacion.busEventosViajes.iniciar?.();
await aplicacion.consumidorEventos?.iniciar?.();
await aplicacion.publicadorEventos?.iniciar?.();
for (const relay of aplicacion.relaysOutbox ?? []) {
  relay.iniciar();
}
aplicacion.reintentosNotificaciones.iniciar();

let apagando = false;

async function apagar(motivo) {
  if (apagando) {
    return;
  }
  apagando = true;
  logger.info('apagado iniciado', { motivo });

  const limite = setTimeout(() => {
    logger.warn('apagado forzado por tiempo límite');
    servidor.closeAllConnections?.();
  }, 10_000);
  limite.unref();

  servidor.close(async (error) => {
    clearTimeout(limite);
    try {
      await aplicacion.cerrar();
    } catch (errorCierre) {
      logger.error('error al cerrar dependencias', { error: errorCierre.message });
    }
    logger.info('apagado completado');
    try {
      await detenerTelemetria();
    } catch (errorTelemetria) {
      logger.error('error al cerrar telemetría', { error: errorTelemetria.message });
    }
    process.exit(error ? 1 : 0);
  });
}

process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
function registrarFatal(error, motivo) {
  const span = trace.getTracer('taxii').startSpan('taxii.process.fatal', {
    attributes: { 'taxii.process.event': motivo },
  });
  marcarErrorEnSpan(span, error);
  span.end();
}

process.on('unhandledRejection', (error) => {
  registrarFatal(error, 'unhandledRejection');
  logger.error('promesa rechazada sin manejar', { error: error?.message, stack: error?.stack });
  apagar('unhandledRejection');
});
process.on('uncaughtException', (error) => {
  registrarFatal(error, 'uncaughtException');
  logger.error('excepción no controlada', { error: error.message, stack: error.stack });
  apagar('uncaughtException');
});
