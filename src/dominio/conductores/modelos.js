export const ESTADOS_HABILITACION = Object.freeze([
  'pendiente', 'observado', 'habilitado', 'suspendido', 'rechazado',
]);
export const ESTADOS_OPERATIVOS = Object.freeze([
  'desconectado', 'no_disponible', 'disponible', 'reservado', 'ocupado',
]);
export const TIPOS_VEHICULO = Object.freeze(['auto', 'moto']);
export const TIPOS_DOCUMENTO = Object.freeze(['licencia', 'seguro', 'cedula']);

export class Conductor {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, usuarioId, telefono, biografia, estadoHabilitacion,
      motivoHabilitacion, estadoOperativo, vehiculoActivoId, creadoEn, actualizadoEn,
    } = this;
    return {
      id, usuarioId, telefono, biografia, estadoHabilitacion,
      motivoHabilitacion, estadoOperativo, vehiculoActivoId, creadoEn, actualizadoEn,
    };
  }
}

export class Vehiculo {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, conductorId, tipo, patente, marca, modelo, anio,
      capacidadPasajeros, accesible, estadoHabilitacion, motivoHabilitacion,
      creadoEn, actualizadoEn,
    } = this;
    return {
      id, conductorId, tipo, patente, marca, modelo, anio,
      capacidadPasajeros, accesible, estadoHabilitacion, motivoHabilitacion,
      creadoEn, actualizadoEn,
    };
  }
}

export class Documento {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, conductorId, vehiculoId, tipo, referencia, venceEn, actualizadoEn } = this;
    return { id, conductorId, vehiculoId, tipo, referencia, venceEn, actualizadoEn };
  }
}

export class CalificacionCliente {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, conductorId, viajeId, clienteUsuarioId, puntaje, comentario, creadoEn } = this;
    return { id, conductorId, viajeId, clienteUsuarioId, puntaje, comentario, creadoEn };
  }
}
