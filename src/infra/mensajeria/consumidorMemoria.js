/**
 * Consumidor de eventos en memoria para `MENSAJERIA_ADAPTADOR=memoria` (ADR 12, decisión 3).
 * Es el `destinatario` que la composición asigna al `publicadorMemoria`: cada evento
 * publicado por el relay se entrega acá de forma inmediata, con la misma forma que el
 * contrato del mensaje de RabbitMQ. `procesar` devuelve la promesa del procesador: si lanza,
 * el publicador cuenta la entrega como fallida y el relay reintenta con backoff.
 */
export function crearConsumidorMemoria({ procesador }) {
  return {
    async procesar(evento) {
      return procesador(evento);
    },

    iniciar() {
      // Sin red que abrir: el consumidor queda listo desde la construcción.
    },

    detener() {
      // Sin recursos que liberar.
    },
  };
}
