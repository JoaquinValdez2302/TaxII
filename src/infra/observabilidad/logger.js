import { logs, SeverityNumber, trace } from '@opentelemetry/api';
import { obtenerContexto } from './contexto.js';
import { redactarCampos, redactarTexto } from './redaccion.js';

const NIVELES = { debug: 10, info: 20, warn: 30, error: 40 };
const SEVERIDAD = {
  debug: { number: SeverityNumber.DEBUG, text: 'DEBUG' },
  info: { number: SeverityNumber.INFO, text: 'INFO' },
  warn: { number: SeverityNumber.WARN, text: 'WARN' },
  error: { number: SeverityNumber.ERROR, text: 'ERROR' },
};
const loggerOtel = logs.getLogger('taxii');

export function registrar(nivel, mensaje, campos = {}) {
  const nivelMinimo = NIVELES[process.env.LOG_LEVEL] ?? NIVELES.info;
  if (NIVELES[nivel] < nivelMinimo) {
    return;
  }

  const { requestId } = obtenerContexto();
  const spanContext = trace.getActiveSpan()?.spanContext();
  const camposSeguros = redactarCampos(campos);
  const texto = redactarTexto(mensaje);
  const correlacion = {
    ...(requestId ? { requestId } : {}),
    ...(spanContext?.traceId
      ? {
          trace_id: spanContext.traceId,
          span_id: spanContext.spanId,
          trace_flags: spanContext.traceFlags,
        }
      : {}),
  };
  const entrada = {
    fecha: new Date().toISOString(),
    nivel,
    mensaje: texto,
    ...correlacion,
    ...camposSeguros,
  };

  const linea = JSON.stringify(entrada);
  if (nivel === 'error') {
    console.error(linea);
  } else {
    console.info(linea);
  }

  const severidad = SEVERIDAD[nivel];
  loggerOtel.emit({
    severityNumber: severidad.number,
    severityText: severidad.text,
    body: texto,
    attributes: {
      ...correlacion,
      ...camposSeguros,
    },
  });
}

export const logger = {
  debug: (mensaje, campos) => registrar('debug', mensaje, campos),
  info: (mensaje, campos) => registrar('info', mensaje, campos),
  warn: (mensaje, campos) => registrar('warn', mensaje, campos),
  error: (mensaje, campos) => registrar('error', mensaje, campos),
};
