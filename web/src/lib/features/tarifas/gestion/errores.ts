import { esErrorApi } from '$lib/api/errores.js';

export { detalleDeError, erroresCampoDe, mensajeDeError } from '../errores.js';

export function codigoDeError(error: unknown): string | undefined {
  return esErrorApi(error) ? error.codigo : undefined;
}

/** El servidor no tiene ninguna versión activa de los parámetros. */
export function esTarifaNoDisponible(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 503 && error.codigo === 'TARIFA_NO_DISPONIBLE';
}

const CONFLICTOS_PARAMETROS = new Set([
  'PARAMETROS_TARIFA_EN_CONFLICTO',
  'CLAVE_IDEMPOTENCIA_REUTILIZADA'
]);

/** 409 que merece un aviso propio: otro administrador cambió la versión o la clave. */
export function esConflictoDeParametros(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409 && CONFLICTOS_PARAMETROS.has(error.codigo);
}

/** Todo 409 de un reintegro explica por qué la orden no lo admite o por qué el importe no sirve. */
export function esConflictoDeReintegro(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409;
}
