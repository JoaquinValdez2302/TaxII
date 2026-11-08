export class ErrorDeDominio extends Error {
  constructor({ codigo, mensaje, estadoHttp = 400, detalles }) {
    super(mensaje);
    this.name = this.constructor.name;
    this.codigo = codigo;
    // `message` lo hereda de Error y sirve para logs y stacks, pero el middleware HTTP y el
    // contrato OpenAPI usan `mensaje`, que es obligatorio en el cuerpo de error. Sin esta
    // asignación, `error.mensaje` quedaba indefinido y la clave desaparecía de la respuesta
    // en todos los errores de dominio.
    this.mensaje = mensaje;
    this.estadoHttp = estadoHttp;
    this.detalles = detalles;
    this.esErrorDeDominio = true;
  }
}

export class ErrorDeValidacion extends ErrorDeDominio {
  constructor(codigo, mensaje, detalles) {
    super({ codigo, mensaje, estadoHttp: 400, detalles });
  }
}

export class ErrorDeAutenticacion extends ErrorDeDominio {
  constructor(codigo = 'NO_AUTENTICADO', mensaje = 'Se requiere autenticación.') {
    super({ codigo, mensaje, estadoHttp: 401 });
  }
}

export class ErrorDeAutorizacion extends ErrorDeDominio {
  constructor(codigo = 'NO_AUTORIZADO', mensaje = 'No tiene permiso para realizar esta operación.') {
    super({ codigo, mensaje, estadoHttp: 403 });
  }
}

export class ErrorNoEncontrado extends ErrorDeDominio {
  constructor(codigo = 'NO_ENCONTRADO', mensaje = 'El recurso no existe.') {
    super({ codigo, mensaje, estadoHttp: 404 });
  }
}

export class ErrorDeConflicto extends ErrorDeDominio {
  constructor(codigo, mensaje) {
    super({ codigo, mensaje, estadoHttp: 409 });
  }
}

export class ErrorDeTasa extends ErrorDeDominio {
  constructor(mensaje = 'Demasiados intentos. Intente nuevamente más tarde.', detalles) {
    super({ codigo: 'DEMASIADOS_INTENTOS', mensaje, estadoHttp: 429, detalles });
  }
}
