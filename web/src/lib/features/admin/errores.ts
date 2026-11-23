import { esErrorApi } from '$lib/api/errores.js';

export function mensajeDeError(
  error: unknown,
  respaldo = 'Ocurrió un error inesperado. Intentá de nuevo.'
): string {
  return esErrorApi(error) ? error.mensaje : respaldo;
}

export function detalleDeError(error: unknown): string | undefined {
  return esErrorApi(error) && error.requestId ? `Referencia: ${error.requestId}` : undefined;
}

export function erroresCampoDe(error: unknown): Record<string, string> {
  return esErrorApi(error) ? error.erroresDeCampo() : {};
}

export function codigoDeError(error: unknown): string | undefined {
  return esErrorApi(error) ? error.codigo : undefined;
}

/** Segundos indicados por `Retry-After` en un 429, si el backend los envió. */
export function segundosDeEspera(error: unknown): number | undefined {
  return esErrorApi(error) ? error.reintentarDespues : undefined;
}

const CONFLICTOS_DE_HABILITACION = new Set(['LICENCIA_NO_VIGENTE', 'DOCUMENTACION_NO_VIGENTE']);

/**
 * `409 LICENCIA_NO_VIGENTE` (perfil) y `409 DOCUMENTACION_NO_VIGENTE` (vehículo)
 * significan que la aprobación no se puede registrar: merecen un aviso aparte
 * del error genérico porque el motivo no es un fallo del servidor.
 */
export function esConflictoDeHabilitacion(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409 && CONFLICTOS_DE_HABILITACION.has(error.codigo);
}
