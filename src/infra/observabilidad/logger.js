import { obtenerContexto } from './contexto.js';

const NIVELES = { debug: 10, info: 20, warn: 30, error: 40 };

export function registrar(nivel, mensaje, campos = {}) {
  const nivelMinimo = NIVELES[process.env.LOG_LEVEL] ?? NIVELES.info;
  if (NIVELES[nivel] < nivelMinimo) {
    return;
  }

  const { requestId } = obtenerContexto();
  const entrada = {
    fecha: new Date().toISOString(),
    nivel,
    mensaje,
    ...(requestId ? { requestId } : {}),
    ...campos,
  };

  const linea = JSON.stringify(entrada);
  if (nivel === 'error') {
    console.error(linea);
  } else {
    console.info(linea);
  }
}

export const logger = {
  debug: (mensaje, campos) => registrar('debug', mensaje, campos),
  info: (mensaje, campos) => registrar('info', mensaje, campos),
  warn: (mensaje, campos) => registrar('warn', mensaje, campos),
  error: (mensaje, campos) => registrar('error', mensaje, campos),
};
