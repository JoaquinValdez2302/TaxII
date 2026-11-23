import { ErrorDeDominio } from '../errores.js';

/**
 * Errores de dominio del módulo de notificaciones (M8). Siguen el estilo del proyecto:
 * `codigo` en mayúsculas, `mensaje` en español y `estadoHttp` acorde al contrato. El
 * middleware central los serializa como `{ error: { codigo, mensaje, ... } }`.
 */

export class ErrorNotificacionAjena extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'NOTIFICACION_AJENA',
      mensaje: 'La notificación pertenece a otro usuario.',
      estadoHttp: 403,
    });
  }
}

export class ErrorNotificacionNoEncontrada extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'NOTIFICACION_NO_ENCONTRADA',
      mensaje: 'La notificación no existe.',
      estadoHttp: 404,
    });
  }
}

export class ErrorNotificacionNoReenviable extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'NOTIFICACION_NO_REENVIABLE',
      mensaje: 'Sólo se puede reenviar una notificación fallida.',
      estadoHttp: 409,
    });
  }
}

export class ErrorQrNoDisponible extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'QR_NO_DISPONIBLE',
      mensaje: 'No se puede emitir un QR para este viaje.',
      estadoHttp: 409,
    });
  }
}

export class ErrorComprobanteNoDisponible extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'COMPROBANTE_NO_DISPONIBLE',
      mensaje: 'El comprobante no existe.',
      estadoHttp: 404,
    });
  }
}

export class ErrorComprobanteAjeno extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'COMPROBANTE_AJENO',
      mensaje: 'El comprobante pertenece a otro usuario.',
      estadoHttp: 403,
    });
  }
}

export class ErrorTicketAjeno extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'TICKET_AJENO',
      mensaje: 'No tiene acceso a este ticket.',
      estadoHttp: 403,
    });
  }
}

export class ErrorTicketNoEncontrado extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'TICKET_NO_ENCONTRADO',
      mensaje: 'El ticket no existe.',
      estadoHttp: 404,
    });
  }
}

export class ErrorTransicionTicketNoPermitida extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'TRANSICION_TICKET_NO_PERMITIDA',
      mensaje: 'El ticket no admite esta transición.',
      estadoHttp: 409,
    });
  }
}

export class ErrorDestinatarioSinContacto extends ErrorDeDominio {
  constructor() {
    super({
      codigo: 'DESTINATARIO_SIN_CONTACTO',
      mensaje: 'El destinatario no tiene un medio de contacto disponible.',
      estadoHttp: 409,
    });
  }
}
