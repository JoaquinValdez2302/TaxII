import { esErrorApi } from '$lib/api/errores.js';

export function erroresCampoDe(error: unknown): Record<string, string> {
  return esErrorApi(error) ? error.erroresDeCampo() : {};
}

export function mensajeDeError(
  error: unknown,
  respaldo = 'Ocurrió un error inesperado. Intentá de nuevo.'
): string {
  if (!esErrorApi(error)) {
    return respaldo;
  }
  if (error.estado === 429 && error.reintentarDespues !== undefined) {
    return `${error.mensaje} Podés reintentar en ${error.reintentarDespues} segundos.`;
  }
  return error.mensaje;
}

export function detalleDeError(error: unknown): string | undefined {
  return esErrorApi(error) && error.requestId ? `Referencia: ${error.requestId}` : undefined;
}

/** El backend responde 409 cuando ya hay 10 métodos activos. */
export function esLimiteMetodosPago(error: unknown): boolean {
  return esErrorApi(error) && error.codigo === 'LIMITE_METODOS_ALCANZADO';
}

/** El método ya no existe (o se eliminó en otra pestaña): corresponde refrescar. */
export function esMetodoPagoNoEncontrado(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 404;
}
