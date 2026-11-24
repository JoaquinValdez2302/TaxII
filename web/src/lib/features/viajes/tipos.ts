import type { components } from '$lib/api/tipos.generated.js';

export type Viaje = components['schemas']['Viaje'];
export type EstadoViaje = 'asignado' | 'arribado' | 'en_curso' | 'finalizado' | 'cancelado';
export type RecorridoViaje = components['schemas']['RecorridoViaje'];
export type CargoCancelacion = NonNullable<Viaje['cargoCancelacion']>;
export type RespuestaCodigoVerificacion = components['schemas']['RespuestaCodigoVerificacion'];
export type RespuestaCancelacionViaje = components['schemas']['RespuestaCancelacionViaje'];
export type RespuestaCrearViaje = components['schemas']['RespuestaCrearViaje'];
export type DatosInicioViaje = components['schemas']['InicioViajeEntrada'];
export type DatosFinalizacionViaje = components['schemas']['FinalizacionViajeEntrada'];

/** Variante C: acompañantes que se suman a un viaje ya abierto. */
export type PuntoDespacho = components['schemas']['PuntoDespacho'];
export type IncorporacionEntrada = components['schemas']['IncorporacionEntrada'];
export type CotizacionIncorporacion = components['schemas']['CotizacionIncorporacion'];
export type RespuestaCotizacionIncorporacion =
  components['schemas']['RespuestaCotizacionIncorporacion'];
export type PasajeroViaje = components['schemas']['PasajeroViaje'];
export type EstadoPasajeroViaje = PasajeroViaje['estado'];
export type PrecioPasajero = components['schemas']['PrecioPasajero'];
export type RespuestaPasajeroViaje = components['schemas']['RespuestaPasajeroViaje'];
export type RespuestaPasajerosViaje = components['schemas']['RespuestaPasajerosViaje'];

export interface DatosCancelacionViaje {
  motivo: string;
}
