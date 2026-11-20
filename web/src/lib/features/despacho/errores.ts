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

const MENSAJES_OFERTA: Record<string, string> = {
  OFERTA_VENCIDA: 'La oferta venció antes de que la aceptaras. Actualizamos la lista de ofertas.',
  OFERTA_NO_VIGENTE:
    'La oferta ya no está vigente: pudo haber sido respondida o haber quedado sin efecto.',
  SOLICITUD_NO_DISPONIBLE:
    'La solicitud ya fue asignada a otro conductor o fue cancelada. Actualizamos la lista.',
  CONDUCTOR_NO_HABILITADO:
    'Tu perfil de conductor no está habilitado. Un administrador debe aprobar tu perfil antes de que puedas tomar viajes.',
  VEHICULO_NO_APTO:
    'El vehículo de esta oferta no está habilitado o le faltan documentos vigentes. Revisá tu documentación.',
  CONDUCTOR_NO_DISPONIBLE:
    'No estás disponible para tomar esta solicitud. Revisá tu estado operativo y tu vehículo activo.',
  OFERTA_NO_ENCONTRADA: 'La oferta ya no existe. Actualizamos la lista de ofertas.',
  OFERTA_AJENA: 'Esta oferta pertenece a otro conductor.'
};

export function mensajeDeOferta(error: unknown): string {
  if (esErrorApi(error)) {
    return MENSAJES_OFERTA[error.codigo] ?? error.mensaje;
  }
  return 'No pudimos responder la oferta. Revisá tu conexión e intentá de nuevo.';
}

const CODIGOS_CONFLICTO_OFERTA = new Set([
  'OFERTA_VENCIDA',
  'OFERTA_NO_VIGENTE',
  'SOLICITUD_NO_DISPONIBLE',
  'CONDUCTOR_NO_HABILITADO',
  'VEHICULO_NO_APTO',
  'CONDUCTOR_NO_DISPONIBLE',
  'OFERTA_NO_ENCONTRADA'
]);

/** Errores que dejan la oferta inservible: conviene refrescar la lista. */
export function esConflictoDeOferta(error: unknown): boolean {
  return esErrorApi(error) && CODIGOS_CONFLICTO_OFERTA.has(error.codigo);
}
