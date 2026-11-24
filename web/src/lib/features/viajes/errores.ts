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

const MENSAJES_INCORPORACION: Record<string, string> = {
  INCORPORACION_NO_PERMITIDA:
    'El viaje ya no admite pasajeros. Sólo se puede sumar mientras el conductor está asignado o en el punto de origen.',
  RUTA_INCOMPATIBLE:
    'El desvío o la demora superan el máximo permitido para este viaje. Probá con un origen o destino más cercano a la ruta actual.',
  VIAJE_SIN_CAPACIDAD: 'El auto ya no tiene lugares disponibles para este viaje.',
  CLIENTE_CON_VIAJE_ACTIVO:
    'Ya participás de otro viaje activo. Terminá o cancelá ese viaje antes de sumarte a otro.',
  YA_ES_PASAJERO: 'Ya sos pasajero de este viaje.',
  MAPAS_NO_DISPONIBLE:
    'El servicio de mapas no está disponible en este momento, así que no podemos calcular el desvío.'
};

const CODIGOS_INCORPORACION = new Set([
  'INCORPORACION_NO_PERMITIDA',
  'RUTA_INCOMPATIBLE',
  'VIAJE_SIN_CAPACIDAD',
  'CLIENTE_CON_VIAJE_ACTIVO',
  'YA_ES_PASAJERO',
  'MAPAS_NO_DISPONIBLE'
]);

/**
 * Mensaje de la cotización y de la incorporación. Los seis conflictos de la variante C tienen
 * un texto propio; un 404 se explica como identificador inexistente y el resto conserva el
 * mensaje del backend (403, 429 y 5xx ya vienen normalizados).
 */
export function mensajeDeIncorporacion(error: unknown): string {
  if (!esErrorApi(error)) {
    return 'No pudimos completar la incorporación. Revisá tu conexión e intentá de nuevo.';
  }
  const propio = MENSAJES_INCORPORACION[error.codigo];
  if (propio) {
    return propio;
  }
  if (error.estado === 404) {
    return 'No encontramos un viaje con ese identificador. Pedile al pasajero principal que te comparta el enlace otra vez.';
  }
  return error.mensaje;
}

/** Los conflictos de la variante C no se arreglan reintentando la misma petición. */
export function esConflictoDeIncorporacion(error: unknown): boolean {
  return esErrorApi(error) && CODIGOS_INCORPORACION.has(error.codigo);
}
