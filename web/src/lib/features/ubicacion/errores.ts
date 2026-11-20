import { esErrorApi } from '$lib/api/errores.js';

const MENSAJES_POR_CODIGO: Record<string, string> = {
  CONDUCTOR_NO_CONECTADO:
    'El servidor rechazó la ubicación porque estás desconectado. Conectate desde el panel del chofer y volvé a intentar.',
  COORDENADAS_INVALIDAS: 'Las coordenadas están fuera del rango permitido.',
  EXACTITUD_INVALIDA: 'La exactitud reportada no es válida.',
  RUMBO_INVALIDO: 'El rumbo reportado no es válido.',
  MARCA_TEMPORAL_INVALIDA: 'La marca temporal de la posición no es válida.',
  POSICION_ANTIGUA: 'La posición enviada es más antigua que la última registrada.',
  USUARIO_NO_ES_CONDUCTOR: 'Esta pantalla es sólo para conductores.',
  UBICACION_AJENA: 'No tenés acceso a esta ubicación.'
};

export function mensajeDeUbicacion(error: unknown): string {
  if (esErrorApi(error)) {
    return MENSAJES_POR_CODIGO[error.codigo] ?? error.mensaje;
  }
  return 'No pudimos enviar tu ubicación. Revisá tu conexión e intentá de nuevo.';
}

export function detalleDeUbicacion(error: unknown): string | undefined {
  return esErrorApi(error) && error.requestId ? `Referencia: ${error.requestId}` : undefined;
}

export function mensajeDeGeolocalizacion(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'El navegador rechazó el permiso de ubicación. Podés habilitarlo o usar las coordenadas manuales o la ubicación simulada.';
    case error.POSITION_UNAVAILABLE:
      return 'El navegador no pudo obtener tu ubicación en este momento. Probá de nuevo o usá la ubicación simulada.';
    case error.TIMEOUT:
      return 'La geolocalización tardó demasiado. Probá de nuevo o usá la ubicación simulada.';
    default:
      return 'No pudimos obtener tu ubicación desde el navegador.';
  }
}
