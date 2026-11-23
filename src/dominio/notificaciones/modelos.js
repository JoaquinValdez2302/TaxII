/**
 * Modelos del módulo de notificaciones (M8, ADR 13). Los estados y las transiciones viven
 * como datos, siguiendo la regla de M6: los casos de uso piden una transición y la constante
 * la autoriza o la rechaza; no hay cadenas de `if` por estado en el servicio.
 *
 * Nada de lo que sale por `aPublico()` expone secretos de otros módulos: el token QR vive en
 * M6 (sólo su `tokenId` aparece acá), el PDF del comprobante queda en el repositorio y los
 * identificadores internos (`eventoId`, usuarios) son referencias, no datos personales.
 */

export const ESTADOS_NOTIFICACION = Object.freeze(['pendiente', 'enviada', 'fallida']);
export const ESTADOS_INTENTO = Object.freeze(['enviado', 'fallido']);
export const ESTADOS_QR = Object.freeze(['vigente', 'usado', 'expirado']);
export const ESTADOS_TICKET = Object.freeze(['abierto', 'en_proceso', 'resuelto', 'cerrado']);

export const TIPOS_NOTIFICACION = Object.freeze([
  'VIAJE_CREADO',
  'CONDUCTOR_ASIGNADO',
  'CONDUCTOR_ARRIBO',
  'VIAJE_INICIADO',
  'VIAJE_FINALIZADO',
  'VIAJE_CANCELADO',
  'PAGO_CAPTURADO',
  'PAGO_RECHAZADO',
  'REINTEGRO_EMITIDO',
  'COMPROBANTE',
]);

export const CANALES = Object.freeze(['email', 'push', 'sms']);

export const TIPOS_COMPROBANTE = Object.freeze(['VIAJE', 'PAGO', 'REINTEGRO']);
export const MOTIVOS_TICKET = Object.freeze([
  'PROBLEMA_VIAJE', 'PROBLEMA_PAGO', 'CONSULTA', 'OTRO',
]);
export const TIPOS_REFERENCIA_TICKET = Object.freeze(['viaje', 'general']);

/**
 * Máquina de estados del ticket (ADR 13, decisión 5). `reabrir` devuelve un ticket resuelto
 * a `en_proceso` para continuar su atención; un ticket `cerrado` es terminal. El `desde`
 * enumera los estados que admiten la transición y `hacia` es su estado de destino.
 */
export const TRANSICIONES_TICKET = Object.freeze({
  atender: Object.freeze({
    desde: Object.freeze(['abierto']),
    hacia: 'en_proceso',
  }),
  resolver: Object.freeze({
    desde: Object.freeze(['en_proceso']),
    hacia: 'resuelto',
  }),
  cerrar: Object.freeze({
    desde: Object.freeze(['abierto', 'en_proceso']),
    hacia: 'cerrado',
  }),
  reabrir: Object.freeze({
    desde: Object.freeze(['resuelto']),
    hacia: 'en_proceso',
  }),
});

export function transicionTicketPermitida(nombre, estado) {
  const transicion = TRANSICIONES_TICKET[nombre];
  return Boolean(transicion) && transicion.desde.includes(estado);
}

/**
 * Notificación generada a partir de un evento del outbox. La clave de negocio
 * `(eventoId, destinatarioUsuarioId, tipo)` la hace idempotente frente a redeliveries
 * (ADR 12, decisión 2): un mensaje repetido no vuelve a enviar.
 */
export class Notificacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, eventoId, destinatarioUsuarioId, tipo, canal, estado, reintentos,
      creadoEn, actualizadoEn, enviadoEn,
    } = this;
    return {
      id, eventoId, destinatarioUsuarioId, tipo, canal, estado, reintentos,
      creadoEn, actualizadoEn, enviadoEn,
    };
  }
}

/** Intento de envío de una notificación. El `numero` lo asigna el repositorio de forma atómica. */
export class IntentoNotificacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, notificacionId, numero, estado, errorCodigo, creadoEn } = this;
    return { id, notificacionId, numero, estado, errorCodigo, creadoEn };
  }
}

/**
 * Emisión de un QR de verificación (RF-8.3, ADR 13, decisión 2). Guarda la referencia al
 * token de M6 (`tokenId`), nunca el token ni su hash: el secreto no se persiste en M8.
 */
export class QrVerificacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, viajeId, tokenId, expiraEn, creadoPor, creadoEn } = this;
    return { id, viajeId, tokenId, expiraEn, creadoPor, creadoEn };
  }
}

/**
 * Comprobante de un viaje, pago o reintegro. Los bytes del PDF viven en el repositorio y no
 * forman parte de la entidad ni de su vista pública; `hashPdf` permite verificar la copia.
 */
export class Comprobante {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { id, referenciaTipo, referenciaId, usuarioId, hashPdf, creadoEn } = this;
    return { id, referenciaTipo, referenciaId, usuarioId, hashPdf, creadoEn };
  }
}

/** Ticket de soporte (RF-8.6). El historial de cambios vive en `historial_tickets`. */
export class Ticket {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, referenciaTipo, referenciaId, motivo, descripcion, estado,
      creadoPorUsuarioId, asignadoAUsuarioId, creadoEn, actualizadoEn, cerradoEn,
    } = this;
    return {
      id, referenciaTipo, referenciaId, motivo, descripcion, estado,
      creadoPorUsuarioId, asignadoAUsuarioId, creadoEn, actualizadoEn, cerradoEn,
    };
  }
}

/** Fila de deduplicación de eventos procesados (ADR 12, decisión 2). */
export class EventoProcesado {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const { eventoId, tipo, procesadoEn } = this;
    return { eventoId, tipo, procesadoEn };
  }
}
