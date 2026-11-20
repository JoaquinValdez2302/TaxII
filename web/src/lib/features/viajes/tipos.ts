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

export interface DatosCancelacionViaje {
  motivo: string;
}
