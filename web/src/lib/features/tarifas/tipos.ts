import type { components } from '$lib/api/tipos.generated.js';

/**
 * Tokens opacos de la pasarela simulada. El backend sólo acepta estos tres y
 * devuelve marca y `ultimos4`: el token nunca se persiste ni se publica.
 */
export const TOKENS_SIMULADOS = [
  'tok_visa_4242',
  'tok_mastercard_5555',
  'tok_rechazo_0000'
] as const;

export type TokenSimulado = (typeof TOKENS_SIMULADOS)[number];

export type MetodoPago = components['schemas']['MetodoPago'];
export type RespuestaMetodoPago = components['schemas']['RespuestaMetodoPago'];
export type RespuestaMetodosPago = components['schemas']['RespuestaMetodosPago'];
export type MetodoPagoEntrada = components['schemas']['MetodoPagoEntrada'];

export type OrdenCobro = components['schemas']['OrdenCobro'];
export type RespuestaPagosPasajero = components['schemas']['RespuestaPagosPasajero'];
export type RespuestaOrdenCobro = components['schemas']['RespuestaOrdenCobro'];
export type TarifaViaje = components['schemas']['TarifaViaje'];
export type RespuestaOrdenesViaje = components['schemas']['RespuestaOrdenesViaje'];

export type EstadoOrdenCobro = OrdenCobro['estado'];
export type TipoOrdenCobro = OrdenCobro['tipo'];
export type ReglaReparto = TarifaViaje['reglaReparto'];
export type MotivoEstadoOrden = NonNullable<OrdenCobro['motivoEstado']>;

/**
 * El esquema generado publica `MetodoPagoActualizacion` como una unión con
 * `unknown`, así que no aporta nada al tipado. La forma real que valida el
 * backend es esta: al menos uno de los dos campos.
 */
export interface DatosActualizarMetodoPago {
  alias?: string;
  predeterminado?: boolean;
}

/** Cuerpo del alta: sólo el token simulado y un alias visible opcional. */
export interface DatosRegistrarMetodoPago {
  token: TokenSimulado;
  alias?: string;
}

/** Filtros del historial; forman parte de la clave de la consulta infinita. */
export interface FiltrosHistorialPagos {
  limite: number;
}
