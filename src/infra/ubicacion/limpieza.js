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

  async function ejecutar() {
    if (ejecutando) {
      return;
    }
    ejecutando = true;
    try {
      const ahora = reloj.ahora().getTime();
      const expiradas = await repositorio.limpiarExpiradas({
        hasta: new Date(ahora - configuracion.ttlMs),
      });
      const podadas = await repositorio.podarHistorial({
        hasta: new Date(ahora - configuracion.retencionDias * MILISEGUNDOS_POR_DIA),
      });
      if (expiradas > 0 || podadas > 0) {
        logger.info('limpieza de ubicaciones ejecutada', { expiradas, podadas });
      }
    } catch (error) {
      logger.warn('limpieza de ubicaciones falló', { error: error.message });
    } finally {
      ejecutando = false;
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
