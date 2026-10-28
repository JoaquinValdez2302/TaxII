import { ErrorDeAutenticacion, ErrorDeAutorizacion } from '../../../dominio/errores.js';

export function autorizar(...rolesPermitidos) {
  return (req, _res, next) => {
    if (!req.autenticacion) {
      return next(new ErrorDeAutenticacion());
    }

    if (!rolesPermitidos.includes(req.autenticacion.rol)) {
      return next(
        new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Su rol no tiene permiso para realizar esta operación.',
        ),
      );
    }

    next();
  };
}
