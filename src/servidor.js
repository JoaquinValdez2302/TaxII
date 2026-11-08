import { cargarEntorno } from './config/entorno.js';
import { crearAplicacion } from './composicion.js';
import { logger } from './infra/observabilidad/logger.js';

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
  });
});

aplicacion.limpiezaUbicacion.iniciar();
aplicacion.vencimientosDespacho.iniciar();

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
    process.exit(error ? 1 : 0);
  });
}

process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
process.on('unhandledRejection', (error) => {
  logger.error('promesa rechazada sin manejar', { error: error?.message, stack: error?.stack });
  apagar('unhandledRejection');
});
process.on('uncaughtException', (error) => {
  logger.error('excepción no controlada', { error: error.message, stack: error.stack });
  apagar('uncaughtException');
});
