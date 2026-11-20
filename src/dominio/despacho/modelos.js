export const ESTADOS_SOLICITUD = Object.freeze([
  'buscando', 'asignada', 'cancelada', 'sin_conductores', 'completada',
]);
export const ESTADOS_SOLICITUD_ACTIVOS = Object.freeze(['buscando', 'asignada']);
export const ESTADOS_OFERTA = Object.freeze([
  'ofrecida', 'aceptada', 'rechazada', 'vencida', 'descartada',
]);
export const DECISIONES_OFERTA = Object.freeze(['aceptada', 'rechazada']);
export const ORIGENES_SOLICITUD = Object.freeze(['inmediata', 'reserva']);
export const TIPOS_EVENTO = Object.freeze([
  'solicitud_creada', 'busqueda_iniciada', 'oferta_emitida', 'oferta_aceptada',
  'oferta_rechazada', 'oferta_vencida', 'solicitud_asignada', 'solicitud_cancelada',
  'busqueda_agotada', 'solicitud_reabierta', 'solicitud_completada',
]);

export class SolicitudDespacho {
  constructor(datos) {
    Object.assign(this, datos);
  }

  estaActiva() {
    return ESTADOS_SOLICITUD_ACTIVOS.includes(this.estado);
  }

  aPublico() {
    const {
      id, clienteUsuarioId, reservaId, origen, destino, tipoVehiculo, plazas, accesible,
      estado, conductorUsuarioId, vehiculoId, estimacion, buscaHasta, asignadaEn,
      cerradaEn, motivoCierre, creadoEn, actualizadoEn,
    } = this;
    return {
      id, clienteUsuarioId, reservaId, origen, destino, tipoVehiculo, plazas, accesible,
      estado, conductorUsuarioId, vehiculoId, estimacion, buscaHasta, asignadaEn,
      cerradaEn, motivoCierre, creadoEn, actualizadoEn,
    };
  }
}

export class Oferta {
  constructor(datos) {
    Object.assign(this, datos);
  }

  estaVigente(ahora) {
    return this.estado === 'ofrecida' && this.venceEn > ahora;
  }

  aPublico() {
    const {
      id, solicitudId, conductorUsuarioId, vehiculoId, estado,
      distanciaMetros, etaSegundos, venceEn, creadoEn, respondidaEn,
    } = this;
    return {
      id, solicitudId, conductorUsuarioId, vehiculoId, estado,
      distanciaMetros, etaSegundos, venceEn, creadoEn, respondidaEn,
    };
  }
}

export class EventoDespacho {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, solicitudId, tipo, actorUsuarioId, datos, creadoEn } = this;
    return { id, solicitudId, tipo, actorUsuarioId, datos, creadoEn };
  }
}
