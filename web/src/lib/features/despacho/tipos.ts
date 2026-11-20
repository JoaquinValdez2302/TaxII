import type { components } from '$lib/api/tipos.generated.js';

export type PuntoDespacho = components['schemas']['PuntoDespacho'];
export type EstimacionRecorrido = components['schemas']['EstimacionRecorrido'];
export type RespuestaEstimacion = components['schemas']['RespuestaEstimacion'];
export type SolicitudDespacho = components['schemas']['SolicitudDespacho'];
export type EstadoSolicitud = SolicitudDespacho['estado'];
export type RespuestaSolicitud = components['schemas']['RespuestaSolicitud'];
export type ListaSolicitudes = components['schemas']['ListaSolicitudes'];
export type RespuestaSolicitudUnica = components['schemas']['RespuestaSolicitudUnica'];
export type OfertaDespacho = components['schemas']['OfertaDespacho'];
export type ResultadoRespuestaOferta = components['schemas']['ResultadoRespuestaOferta'];
export type DecisionOferta = 'aceptada' | 'rechazada';

export type TipoVehiculoSolicitud = 'auto' | 'moto' | null;

export interface DatosEstimacion {
  origen: PuntoDespacho;
  destino: PuntoDespacho;
}

export interface DatosSolicitud {
  origen: PuntoDespacho;
  destino: PuntoDespacho;
  tipoVehiculo?: TipoVehiculoSolicitud;
  plazas?: number;
  accesible?: boolean;
}

export interface DatosCancelacionSolicitud {
  motivo: string;
}
