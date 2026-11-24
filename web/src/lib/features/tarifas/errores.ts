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

/** 402: el cobro fue rechazado y la orden sigue pendiente para reintentar. */
export function esPagoRechazado(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 402 && error.codigo === 'PAGO_RECHAZADO';
}

/** 409: no hay método predeterminado y el cuerpo tampoco indicó uno. */
export function esSinMetodoPago(error: unknown): boolean {
  return esErrorApi(error) && error.codigo === 'SIN_METODO_PAGO';
}

/** 502: la autorización quedó registrada pero la captura no se completó. */
export function esPagoNoCapturado(error: unknown): boolean {
  return esErrorApi(error) && error.codigo === 'PAGO_NO_CAPTURADO';
}

/** 409: el estado actual de la orden ya no admite un cobro. */
export function esOrdenNoPagable(error: unknown): boolean {
  return esErrorApi(error) && error.codigo === 'ORDEN_NO_PAGABLE';
}
