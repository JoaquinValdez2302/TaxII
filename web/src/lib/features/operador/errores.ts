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
