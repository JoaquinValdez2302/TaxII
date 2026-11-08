/**
 * Bus de eventos en proceso para el SSE de M6 (ADR 8, decisión 5).
 *
 * Limitación conocida y aceptada para TP1: con varias instancias detrás de un balanceador,
 * un suscriptor sólo recibe en vivo los eventos originados en su propia instancia. La
 * recuperación por `Last-Event-ID` la vuelve inocua, porque al reconectar el cliente lee el
 * historial de transiciones desde la base. En TP2 se reemplaza por Redis o RabbitMQ detrás
 * de este mismo puerto.
 */
export function crearBusEventosMemoria({ logger } = {}) {
  const suscriptores = new Map();

  return {
    publicar(viajeId, evento) {
      const escuchas = suscriptores.get(viajeId);
      if (!escuchas) {
        return;
      }
      for (const escucha of [...escuchas]) {
        try {
          escucha(evento);
        } catch (error) {
          // Un suscriptor que falla no puede interrumpir la transición ni a los demás.
          logger?.warn('suscriptor de eventos de viaje falló', {
            viajeId, error: error.message,
          });
          escuchas.delete(escucha);
        }
      }
    },

    suscribir(viajeId, escucha) {
      if (!suscriptores.has(viajeId)) {
        suscriptores.set(viajeId, new Set());
      }
      suscriptores.get(viajeId).add(escucha);

      return () => {
        const escuchas = suscriptores.get(viajeId);
        if (!escuchas) {
          return;
        }
        escuchas.delete(escucha);
        if (escuchas.size === 0) {
          suscriptores.delete(viajeId);
        }
      };
    },

    /** Para pruebas y diagnóstico. */
    cantidadDeSuscriptores(viajeId) {
      return suscriptores.get(viajeId)?.size ?? 0;
    },
  };
}
