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

  async function ejecutar() {
    if (ejecutando) {
      return;
    }
    ejecutando = true;
    try {
      const resumen = await casos.procesarVencimientos();
      const huboTrabajo = resumen.ofertasVencidas > 0 ||
        resumen.busquedasCerradas > 0 ||
        resumen.solicitudesReofertadas > 0;
      if (huboTrabajo) {
        logger.info('vencimientos de despacho procesados', resumen);
      }
    } catch (error) {
      logger.warn('procesamiento de vencimientos falló', { error: error.message });
    } finally {
      ejecutando = false;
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
