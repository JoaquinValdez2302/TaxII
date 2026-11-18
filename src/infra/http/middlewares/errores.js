import { trace } from '@opentelemetry/api';
import { ZodError } from 'zod';
import { obtenerRequestId } from '../../observabilidad/contexto.js';
import { logger } from '../../observabilidad/logger.js';
import { marcarErrorEnSpan } from '../../observabilidad/spanErrores.js';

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

function spanActivo() {
  const span = trace.getActiveSpan();
  return span?.isRecording?.() ? span : null;
}

export function manejarErrores(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof ZodError) {
    const span = spanActivo();
    if (span) {
      marcarErrorEnSpan(span, error, { esperado: true });
      span.setAttribute('taxii.error.codigo', 'DATOS_INVALIDOS');
      span.setAttribute('taxii.http.status_code', 400);
    }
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
    const span = spanActivo();
    if (span) {
      marcarErrorEnSpan(span, error, { esperado: true });
      span.setAttribute('taxii.http.status_code', error.estadoHttp);
    }
    return respuestaError(
      res,
      error.estadoHttp,
      error.codigo,
      error.mensaje,
      error.detalles,
    );
  }

  if (error?.type === 'entity.parse.failed') {
    const span = spanActivo();
    if (span) {
      marcarErrorEnSpan(span, error, { esperado: true });
      span.setAttribute('taxii.error.codigo', 'JSON_INVALIDO');
      span.setAttribute('taxii.http.status_code', 400);
    }
    return respuestaError(res, 400, 'JSON_INVALIDO', 'El cuerpo no es un JSON válido.');
  }

  if (error?.type === 'entity.too.large') {
    const span = spanActivo();
    if (span) {
      marcarErrorEnSpan(span, error, { esperado: true });
      span.setAttribute('taxii.error.codigo', 'CUERPO_DEMASIADO_GRANDE');
      span.setAttribute('taxii.http.status_code', 413);
    }
    return respuestaError(res, 413, 'CUERPO_DEMASIADO_GRANDE', 'El cuerpo es demasiado grande.');
  }

  const span = spanActivo();
  if (span) {
    marcarErrorEnSpan(span, error);
    span.setAttribute('taxii.http.status_code', 500);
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
