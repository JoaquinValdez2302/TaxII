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

export function esErrorNoEncontrado(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 404;
}

export function esErrorProhibido(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 403;
}

const MENSAJES_ACCION: Record<string, string> = {
  TRANSICION_NO_PERMITIDA:
    'El viaje ya cambió de estado y esa acción no está disponible. Actualizamos la información.',
  INICIO_BLOQUEADO:
    'Se agotaron los intentos de verificación. Pedile al pasajero que emita un código nuevo.',
  CODIGO_NO_EMITIDO: 'El pasajero todavía no emitió el código de inicio del viaje.',
  VIAJE_AJENO: 'Este viaje no está asignado a tu usuario.',
  VIAJE_NO_ENCONTRADO: 'El viaje ya no existe.'
};

/** Mensaje de una acción del conductor; conserva el detalle del backend cuando aporta. */
export function mensajeDeAccionViaje(error: unknown): string {
  if (esErrorApi(error)) {
    return MENSAJES_ACCION[error.codigo] ?? error.mensaje;
  }
  return 'No pudimos completar la acción. Revisá tu conexión e intentá de nuevo.';
}
