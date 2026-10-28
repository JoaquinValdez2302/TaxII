import { ZodError } from 'zod';
import { obtenerRequestId } from '../../observabilidad/contexto.js';
import { logger } from '../../observabilidad/logger.js';

export function respuestaError(res, estado, codigo, mensaje, detalles) {
  return res.status(estado).json({
    error: {
      codigo,
      mensaje,
      ...(detalles ? { detalles } : {}),
      requestId: obtenerRequestId(),
    },
  });
}

export function manejarErrores(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof ZodError) {
    return respuestaError(
      res,
      400,
      'DATOS_INVALIDOS',
      'La petición contiene datos inválidos.',
      error.issues.map((issue) => ({
        campo: issue.path.join('.'),
        mensaje: issue.message,
      })),
    );
  }

  if (error?.esErrorDeDominio) {
    return respuestaError(
      res,
      error.estadoHttp,
      error.codigo,
      error.mensaje,
      error.detalles,
    );
  }

  if (error?.type === 'entity.parse.failed') {
    return respuestaError(res, 400, 'JSON_INVALIDO', 'El cuerpo no es un JSON válido.');
  }

  if (error?.type === 'entity.too.large') {
    return respuestaError(res, 413, 'CUERPO_DEMASIADO_GRANDE', 'El cuerpo es demasiado grande.');
  }

  logger.error('error no controlado', {
    error: error?.message,
    stack: error?.stack,
    metodo: req.method,
    ruta: req.path,
  });

  return respuestaError(
    res,
    500,
    'ERROR_INTERNO',
    'Ocurrió un error interno. Contacte al soporte con el identificador de la solicitud.',
  );
}
