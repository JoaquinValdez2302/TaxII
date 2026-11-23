/**
 * Bus de eventos de viaje sobre pub/sub de Redis (ADR 12, decisión 1).
 *
 * Implementa el mismo puerto `BusEventos` que el bus en proceso: los suscriptores locales
 * (SSE) se registran por viaje en memoria y cada instancia publica en un canal por viaje
 * (`taxii:viaje:{id}`), de modo que una instancia que publica retransmite a todas las
 * instancias suscritas sin molestar a los viajes que nadie mira.
 *
 * Usa una conexión suscriptora separada de la publicadora: una conexión en modo suscriptor
 * no puede ejecutar comandos normales. `publicar` sigue siendo síncrono para el dominio y
 * dispara el `PUBLISH` sin bloquear el flujo del viaje; si Redis no está disponible el error
 * se registra y el evento no se pierde, porque el cliente se recupera con `Last-Event-ID`
 * leyendo el historial de transiciones (ADR 8, decisión 5). La recuperación no depende del
 * pub/sub.
 */
const PREFIJO_CANAL = 'taxii:viaje:';
const PATRON_CANALES = `${PREFIJO_CANAL}*`;

export function crearBusEventosRedis({ clientePublicador, clienteSuscriptor, logger }) {
  const suscriptores = new Map();
  let suscripcionActiva = false;
  let cerrado = false;

  function despachar(viajeId, evento) {
    const escuchas = suscriptores.get(viajeId);
    if (!escuchas) {
      return;
    }
    for (const escucha of [...escuchas]) {
      try {
        escucha(evento);
      } catch (error) {
        // Un suscriptor que falla no puede interrumpir la entrega a los demás.
        logger?.warn('suscriptor de eventos de viaje falló', {
          viajeId, error: error.message,
        });
        escuchas.delete(escucha);
      }
    }
  }

  return {
    publicar(viajeId, evento) {
      try {
        clientePublicador.publish(
          `${PREFIJO_CANAL}${viajeId}`, JSON.stringify(evento),
        ).catch((error) => {
          logger?.warn('publicación de evento de viaje falló', {
            viajeId, error: error.message,
          });
        });
      } catch (error) {
        logger?.warn('publicación de evento de viaje falló', {
          viajeId, error: error.message,
        });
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

    async iniciar() {
      if (suscripcionActiva) {
        return;
      }
      if (!clientePublicador.isOpen) {
        await clientePublicador.connect();
      }
      if (!clienteSuscriptor.isOpen) {
        await clienteSuscriptor.connect();
      }
      await clienteSuscriptor.pSubscribe(PATRON_CANALES, (mensaje, canal) => {
        try {
          const viajeId = canal.slice(PREFIJO_CANAL.length);
          despachar(viajeId, JSON.parse(mensaje));
        } catch (error) {
          logger?.warn('evento de viaje no procesable', { canal, error: error.message });
        }
      });
      suscripcionActiva = true;
    },

    async cerrar() {
      if (cerrado) {
        return;
      }
      cerrado = true;
      try {
        await clienteSuscriptor.pUnsubscribe(PATRON_CANALES);
      } catch {
        // La conexión puede estar cerrada o no haber iniciado nunca; se ignora.
      }
      await clienteSuscriptor.quit().catch(() => {});
      await clientePublicador.quit().catch(() => {});
    },
  };
}
