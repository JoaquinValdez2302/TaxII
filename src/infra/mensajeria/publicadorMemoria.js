/**
 * Publicador en memoria para `MENSAJERIA_ADAPTADOR=memoria` (ADR 12, decisión 3). El
 * consumidor M8 en proceso asigna `destinatario` a una función asíncrona que recibe cada
 * evento; `publicar` la espera y sólo devuelve `false` si la función lanza. Acá no se
 * registra nada: el relay es quien relata el resultado al repositorio del outbox.
 */
export function crearPublicadorMemoria() {
  const estado = { destinatario: null };

  return {
    get destinatario() {
      return estado.destinatario;
    },

    set destinatario(valor) {
      estado.destinatario = valor;
    },

    async publicar(evento) {
      if (!estado.destinatario) {
        return true;
      }
      try {
        await estado.destinatario(evento);
        return true;
      } catch {
        return false;
      }
    },
  };
}
