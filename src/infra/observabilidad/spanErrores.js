import { SpanStatusCode } from '@opentelemetry/api';
import { redactarError, redactarTexto } from './redaccion.js';

export function marcarErrorEnSpan(span, error, { esperado = false } = {}) {
  if (!span?.isRecording?.()) {
    return;
  }

  if (esperado || error?.esErrorDeDominio) {
    span.setAttribute('taxii.result', 'error_dominio');
    if (error?.codigo) {
      span.setAttribute('taxii.error.codigo', String(error.codigo));
    }
    return;
  }

  const sanitizado = redactarError(error);
  const excepcion = new Error(redactarTexto(sanitizado.mensaje));
  excepcion.name = sanitizado.nombre;

  span.recordException(excepcion);
  span.setAttribute('taxii.result', 'error');
  span.setAttribute('taxii.error.codigo', String(error?.codigo ?? 'ERROR_INTERNO'));
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: redactarTexto(error?.codigo ?? 'Error interno'),
  });
}
