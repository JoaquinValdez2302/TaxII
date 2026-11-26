import {
  ESTADOS_SOLICITUD_ACTIVOS, Oferta, SolicitudDespacho,
} from '../../../dominio/despacho/modelos.js';

/**
 * Adaptador en memoria. Las transiciones que deciden carreras (`crearSolicitud`, `asignar`,
 * `cancelar`, `responderOferta`) se resuelven en un bloque síncrono sin `await` intermedio:
 * en el modelo de concurrencia de Node.js eso las hace atómicas, igual que el
 * `SELECT ... FOR UPDATE` del adaptador PostgreSQL (ADR 4).
 */
export function crearRepositorioDespachoMemoria() {
  const solicitudes = new Map();
  const ofertas = new Map();
  const eventos = [];

  const clonarSolicitud = (solicitud) => new SolicitudDespacho({ ...solicitud });
  const clonarOferta = (oferta) => new Oferta({ ...oferta });

  function solicitudActiva(clienteUsuarioId) {
    return [...solicitudes.values()].find(
      (solicitud) => solicitud.clienteUsuarioId === clienteUsuarioId &&
        ESTADOS_SOLICITUD_ACTIVOS.includes(solicitud.estado),
    ) ?? null;
  }

  function ofertasDeSolicitud(solicitudId) {
    return [...ofertas.values()].filter((oferta) => oferta.solicitudId === solicitudId);
  }

  return {
    async crearSolicitud(solicitud) {
      if (solicitudActiva(solicitud.clienteUsuarioId)) {
        return null;
      }
      solicitudes.set(solicitud.id, solicitud);
      return clonarSolicitud(solicitud);
    },

    async buscarSolicitud(id) {
      const solicitud = solicitudes.get(id);
      return solicitud ? clonarSolicitud(solicitud) : null;
    },

    async buscarSolicitudPorReserva(reservaId) {
      const solicitud = [...solicitudes.values()].find(
        (candidata) => candidata.reservaId === reservaId,
      );
      return solicitud ? clonarSolicitud(solicitud) : null;
    },

    async buscarSolicitudActivaDeCliente(clienteUsuarioId) {
      const solicitud = solicitudActiva(clienteUsuarioId);
      return solicitud ? clonarSolicitud(solicitud) : null;
    },

    async listarSolicitudesDeCliente({ clienteUsuarioId, limite }) {
      return [...solicitudes.values()]
        .filter((solicitud) => solicitud.clienteUsuarioId === clienteUsuarioId)
        .sort((a, b) => b.creadoEn - a.creadoEn)
        .slice(0, limite)
        .map(clonarSolicitud);
    },

    /**
     * Cola de operación (GET /operador/solicitudes): replica el filtro, el orden y los
     * conteos del adaptador PostgreSQL. `estados` nulo significa «sin filtro» (`todas`).
     * `ofertasVigentes` usa `Oferta.estaVigente`, de modo que una oferta `ofrecida` ya
     * vencida no cuenta aunque la tarea de vencimientos todavía no la haya marcado. El
     * desempate por `id` ascendente mantiene estable el cursor-desplazamiento, y `total` se
     * calcula antes de recortar la página.
     */
    async listarOperacion({
      estados = null, clienteUsuarioId = null, limite, desplazamiento, ahora,
    }) {
      const porFecha = (a, b) => new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime();
      const porIdAscendente = (a, b) => (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0));

      const filtradas = [...solicitudes.values()]
        .filter((solicitud) => !estados || estados.includes(solicitud.estado))
        .filter((solicitud) => !clienteUsuarioId || solicitud.clienteUsuarioId === clienteUsuarioId)
        .sort((a, b) => porFecha(a, b) || porIdAscendente(a, b));

      return {
        solicitudes: filtradas
          .slice(desplazamiento, desplazamiento + limite)
          .map((solicitud) => {
            const propias = ofertasDeSolicitud(solicitud.id);
            return {
              solicitud: clonarSolicitud(solicitud),
              ofertasEmitidas: propias.length,
              ofertasVigentes: propias.filter((oferta) => oferta.estaVigente(ahora)).length,
            };
          }),
        total: filtradas.length,
      };
    },

    async guardarOfertas(nuevas) {
      const guardadas = [];
      for (const oferta of nuevas) {
        const duplicada = ofertasDeSolicitud(oferta.solicitudId).some(
          (existente) => existente.conductorUsuarioId === oferta.conductorUsuarioId,
        );
        if (duplicada) {
          continue;
        }
        ofertas.set(oferta.id, oferta);
        guardadas.push(clonarOferta(oferta));
      }
      return guardadas;
    },

    async buscarOferta(id) {
      const oferta = ofertas.get(id);
      return oferta ? clonarOferta(oferta) : null;
    },

    async listarConductoresOfertados(solicitudId) {
      return ofertasDeSolicitud(solicitudId).map((oferta) => oferta.conductorUsuarioId);
    },

    async listarOfertasVigentesDeConductor({ conductorUsuarioId, ahora }) {
      return [...ofertas.values()]
        .filter((oferta) => oferta.conductorUsuarioId === conductorUsuarioId &&
          oferta.estaVigente(ahora))
        .sort((a, b) => a.venceEn - b.venceEn)
        .map(clonarOferta);
    },

    async responderOferta({ ofertaId, estado, ahora }) {
      const oferta = ofertas.get(ofertaId);
      if (!oferta || oferta.estado !== 'ofrecida') {
        return null;
      }
      const actualizada = new Oferta({ ...oferta, estado, respondidaEn: ahora });
      ofertas.set(ofertaId, actualizada);
      return clonarOferta(actualizada);
    },

    async asignar({ solicitudId, ofertaId, conductorUsuarioId, vehiculoId, ahora }) {
      // Sección crítica: sin `await` entre la verificación y la escritura.
      const solicitud = solicitudes.get(solicitudId);
      const oferta = ofertas.get(ofertaId);

      if (!solicitud || solicitud.estado !== 'buscando') {
        return null;
      }
      if (!oferta || oferta.estado !== 'ofrecida' || oferta.solicitudId !== solicitudId) {
        return null;
      }
      // No se mira si el conductor ya tuvo otra solicitud: al terminar el viaje la solicitud
      // queda `completada` (o `cancelada`), fuera de los índices parciales, y no debe impedir
      // un viaje nuevo. Q-3 ya queda cubierta por `servicioConductores.reservar`, que exige al
      // conductor en `disponible`, y por los índices únicos de viajes activos. El adaptador
      // PostgreSQL tampoco inspecciona el historial de solicitudes acá.
      const asignada = new SolicitudDespacho({
        ...solicitud,
        estado: 'asignada',
        conductorUsuarioId,
        vehiculoId,
        asignadaEn: ahora,
        actualizadoEn: ahora,
      });
      solicitudes.set(solicitudId, asignada);
      ofertas.set(ofertaId, new Oferta({ ...oferta, estado: 'aceptada', respondidaEn: ahora }));

      for (const otra of ofertasDeSolicitud(solicitudId)) {
        if (otra.id !== ofertaId && otra.estado === 'ofrecida') {
          ofertas.set(otra.id, new Oferta({ ...otra, estado: 'descartada', respondidaEn: ahora }));
        }
      }

      // Un conductor que acepta queda ocupado, así que las ofertas que tenga pendientes en
      // OTRAS solicitudes ya no puede tomarlas. Si se las deja vivas, esas solicitudes esperan
      // hasta que venzan por TTL (30 s) para recién entonces ser reofertadas, aunque desde
      // este instante se sabe que no van a prosperar. Descartarlas acá las devuelve de
      // inmediato al circuito: la tarea de vencimientos las reoferta en su próxima pasada.
      for (const pendiente of ofertas.values()) {
        if (pendiente.conductorUsuarioId === conductorUsuarioId
          && pendiente.solicitudId !== solicitudId
          && pendiente.estado === 'ofrecida') {
          ofertas.set(
            pendiente.id,
            new Oferta({ ...pendiente, estado: 'descartada', respondidaEn: ahora }),
          );
        }
      }

      return clonarSolicitud(asignada);
    },

    async cancelar({ solicitudId, motivo, ahora }) {
      // Sección crítica: compite con `asignar` sobre la misma solicitud.
      const solicitud = solicitudes.get(solicitudId);
      if (!solicitud || !ESTADOS_SOLICITUD_ACTIVOS.includes(solicitud.estado)) {
        return null;
      }

      const cancelada = new SolicitudDespacho({
        ...solicitud,
        estado: 'cancelada',
        cerradaEn: ahora,
        motivoCierre: motivo,
        actualizadoEn: ahora,
      });
      solicitudes.set(solicitudId, cancelada);

      for (const oferta of ofertasDeSolicitud(solicitudId)) {
        if (oferta.estado === 'ofrecida') {
          ofertas.set(oferta.id, new Oferta({
            ...oferta, estado: 'descartada', respondidaEn: ahora,
          }));
        }
      }

      return clonarSolicitud(cancelada);
    },

    async completar({ solicitudId, ahora }) {
      // Sección crítica: compite con `cancelar` y `reabrir` sobre la misma solicitud.
      const solicitud = solicitudes.get(solicitudId);
      if (!solicitud || solicitud.estado !== 'asignada') {
        return null;
      }
      const completada = new SolicitudDespacho({
        ...solicitud,
        estado: 'completada',
        cerradaEn: ahora,
        motivoCierre: 'Viaje finalizado.',
        actualizadoEn: ahora,
      });
      solicitudes.set(solicitudId, completada);
      return clonarSolicitud(completada);
    },

    async reabrir({ solicitudId, buscaHasta, ahora }) {
      // Sección crítica: compite con `cancelar` sobre la misma solicitud.
      const solicitud = solicitudes.get(solicitudId);
      if (!solicitud || solicitud.estado !== 'asignada') {
        return null;
      }
      const reabierta = new SolicitudDespacho({
        ...solicitud,
        estado: 'buscando',
        conductorUsuarioId: null,
        vehiculoId: null,
        asignadaEn: null,
        buscaHasta,
        actualizadoEn: ahora,
      });
      solicitudes.set(solicitudId, reabierta);
      return clonarSolicitud(reabierta);
    },

    async vencerOfertas({ hasta }) {
      const vencidas = [];
      for (const oferta of ofertas.values()) {
        if (oferta.estado === 'ofrecida' && oferta.venceEn <= hasta) {
          const actualizada = new Oferta({ ...oferta, estado: 'vencida', respondidaEn: hasta });
          ofertas.set(oferta.id, actualizada);
          vencidas.push(clonarOferta(actualizada));
        }
      }
      return vencidas;
    },

    async cerrarBusquedasAgotadas({ hasta }) {
      const cerradas = [];
      for (const solicitud of solicitudes.values()) {
        if (solicitud.estado === 'buscando' && solicitud.buscaHasta <= hasta) {
          const cerrada = new SolicitudDespacho({
            ...solicitud,
            estado: 'sin_conductores',
            cerradaEn: hasta,
            motivoCierre: 'No se encontraron conductores disponibles.',
            actualizadoEn: hasta,
          });
          solicitudes.set(solicitud.id, cerrada);
          cerradas.push(clonarSolicitud(cerrada));
        }
      }
      return cerradas;
    },

    async listarBuscandoSinOfertasVigentes({ ahora }) {
      return [...solicitudes.values()]
        .filter((solicitud) => solicitud.estado === 'buscando' &&
          solicitud.buscaHasta > ahora &&
          !ofertasDeSolicitud(solicitud.id).some((oferta) => oferta.estaVigente(ahora)))
        .map(clonarSolicitud);
    },

    async registrarEvento(evento) {
      eventos.push(evento);
      return evento;
    },

    async listarEventos(solicitudId) {
      return eventos
        .filter((evento) => evento.solicitudId === solicitudId)
        .sort((a, b) => a.creadoEn - b.creadoEn);
    },
  };
}
