import { esErrorApi } from '$lib/api/errores.js';

export function esPerfilNoEncontrado(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 404 && error.codigo === 'PERFIL_NO_ENCONTRADO';
}

export function erroresCampoDe(error: unknown): Record<string, string> {
  return esErrorApi(error) ? error.erroresDeCampo() : {};
}

export function mensajeDeError(
  error: unknown,
  respaldo = 'Ocurrió un error inesperado. Intentá de nuevo.'
): string {
  return esErrorApi(error) ? error.mensaje : respaldo;
}

export function detalleDeError(error: unknown): string | undefined {
  return esErrorApi(error) && error.requestId ? `Referencia: ${error.requestId}` : undefined;
}

export function esLimiteDeDirecciones(error: unknown): boolean {
  return esErrorApi(error) && error.codigo === 'DIRECCION_LIMITE_ALCANZADO';
}
