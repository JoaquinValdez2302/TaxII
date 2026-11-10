export const ESTADOS_VIAJE = Object.freeze([
  'asignado', 'arribado', 'en_curso', 'finalizado', 'cancelado',
]);
export const ESTADOS_VIAJE_ACTIVOS = Object.freeze(['asignado', 'arribado', 'en_curso']);
export const ESTADOS_VIAJE_TERMINALES = Object.freeze(['finalizado', 'cancelado']);
export const ORIGENES_CANCELACION = Object.freeze(['cliente', 'conductor', 'operador']);
export const ESTADOS_PASAJERO = Object.freeze(['activo', 'finalizado', 'cancelado']);
export const REGLAS_REPARTO = Object.freeze(['partes_iguales']);
export const TIPOS_TRANSICION = Object.freeze([
  'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'intento_fallido',
  'viaje_iniciado', 'viaje_finalizado', 'viaje_cancelado', 'pasajero_incorporado',
]);

/**
 * Tabla única de transiciones permitidas (RF-6.1, ADR 8). Los casos de uso no deciden:
 * piden la transición y esta constante la autoriza o la rechaza.
 *
 * `actores` son los roles autorizados. `cliente` y `conductor` exigen además pertenencia al
 * viaje, que se verifica aparte: el rol nunca alcanza por sí solo.
 */
export const TRANSICIONES = Object.freeze({
  arribar: Object.freeze({
    desde: Object.freeze(['asignado']),
    hacia: 'arribado',
    actores: Object.freeze(['conductor']),
  }),
  iniciar: Object.freeze({
    desde: Object.freeze(['arribado']),
    hacia: 'en_curso',
    actores: Object.freeze(['conductor']),
  }),
  finalizar: Object.freeze({
    desde: Object.freeze(['en_curso']),
    hacia: 'finalizado',
    actores: Object.freeze(['conductor']),
  }),
  cancelarCliente: Object.freeze({
    desde: Object.freeze(['asignado', 'arribado']),
    hacia: 'cancelado',
    actores: Object.freeze(['cliente']),
  }),
  cancelarConductor: Object.freeze({
    desde: Object.freeze(['asignado', 'arribado']),
    hacia: 'cancelado',
    actores: Object.freeze(['conductor']),
  }),
  cancelarOperador: Object.freeze({
    desde: Object.freeze(['asignado', 'arribado', 'en_curso']),
    hacia: 'cancelado',
    actores: Object.freeze(['operador', 'administrador']),
  }),
});

export function transicionPermitida(nombre, estadoActual) {
  const transicion = TRANSICIONES[nombre];
  return Boolean(transicion) && transicion.desde.includes(estadoActual);
}

export class Viaje {
  constructor(datos) {
    Object.assign(this, datos);
  }

  estaActivo() {
    return ESTADOS_VIAJE_ACTIVOS.includes(this.estado);
  }

  esTerminal() {
    return ESTADOS_VIAJE_TERMINALES.includes(this.estado);
  }

  participa(usuarioId) {
    return this.clienteUsuarioId === usuarioId || this.conductorUsuarioId === usuarioId;
  }

  esClientePrincipal(usuarioId) {
    return this.clienteUsuarioId === usuarioId;
  }

  /**
   * El código de verificación nunca sale por acá, ni en claro ni hasheado: se entrega una
   * sola vez al cliente que lo emite (RF-6.4, ADR 8). `codigoEmitido` e `inicioBloqueado`
   * sí son visibles, porque son estado del viaje y no secretos.
   */
  aPublico() {
    const {
      id, solicitudId, clienteUsuarioId, conductorUsuarioId, vehiculoId,
      origen, destino, estado, estimacion, recorrido, capacidadPasajeros,
      arribadoEn, iniciadoEn, finalizadoEn, canceladoEn, canceladoPor,
      motivoCancelacion, cargoCancelacion, codigoEmitido, inicioBloqueado,
      creadoEn, actualizadoEn,
    } = this;
    return {
      id, solicitudId, clienteUsuarioId, conductorUsuarioId, vehiculoId,
      origen, destino, estado, estimacion, recorrido, capacidadPasajeros,
      arribadoEn, iniciadoEn, finalizadoEn, canceladoEn, canceladoPor,
      motivoCancelacion, cargoCancelacion, codigoEmitido, inicioBloqueado,
      creadoEn, actualizadoEn,
    };
  }
}

/** Acompañante de un viaje compartido (VC-7). El pasajero principal vive en `Viaje`. */
export class PasajeroViaje {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, viajeId, clienteUsuarioId, origen, destino, estado, desvioMetros,
      demoraSegundos, precio, incorporadoEn, creadoEn, actualizadoEn,
    } = this;
    return {
      id, viajeId, clienteUsuarioId, principal: false, origen, destino, estado,
      desvioMetros, demoraSegundos, precio, incorporadoEn, creadoEn, actualizadoEn,
    };
  }
}

export class TransicionViaje {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, viajeId, secuencia, tipo, estadoAnterior, estadoNuevo,
      actorUsuarioId, actorRol, motivo, datos, creadoEn,
    } = this;
    return {
      id, viajeId, secuencia, tipo, estadoAnterior, estadoNuevo,
      actorUsuarioId, actorRol, motivo, datos, creadoEn,
    };
  }

  /** Forma de un evento SSE: el `id` es la secuencia, que alimenta `Last-Event-ID`. */
  aEvento() {
    return {
      id: this.secuencia,
      tipo: this.tipo,
      datos: {
        viajeId: this.viajeId,
        secuencia: this.secuencia,
        tipo: this.tipo,
        estadoAnterior: this.estadoAnterior,
        estadoNuevo: this.estadoNuevo,
        motivo: this.motivo ?? null,
        creadoEn: this.creadoEn,
        ...this.datos,
      },
    };
  }
}
