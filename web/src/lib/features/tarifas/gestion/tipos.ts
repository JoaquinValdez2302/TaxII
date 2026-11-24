import type { components } from '$lib/api/tipos.generated.js';
import type { EstadoOrdenCobro, TipoOrdenCobro } from '../tipos.js';

export type ParametrosTarifarios = components['schemas']['ParametrosTarifarios'];
export type ParametrosTarifariosEntrada = components['schemas']['ParametrosTarifariosEntrada'];
export type RespuestaParametrosTarifarios = components['schemas']['RespuestaParametrosTarifarios'];
export type RespuestaOrdenesAdministracion =
  components['schemas']['RespuestaOrdenesAdministracion'];
export type ReintegroEntrada = components['schemas']['ReintegroEntrada'];
export type RespuestaReintegro = components['schemas']['RespuestaReintegro'];
export type OperacionPago = components['schemas']['OperacionPago'];
export type Liquidacion = components['schemas']['Liquidacion'];
export type LineaLiquidacion = components['schemas']['LineaLiquidacion'];
export type LiquidacionEntrada = components['schemas']['LiquidacionEntrada'];
export type RespuestaLiquidaciones = components['schemas']['RespuestaLiquidaciones'];
export type RespuestaLiquidacionDetalle = components['schemas']['RespuestaLiquidacionDetalle'];
export type RespuestaCrearLiquidacion = components['schemas']['RespuestaCrearLiquidacion'];
export type RespuestaPagoLiquidacion = components['schemas']['RespuestaPagoLiquidacion'];
export type { EstadoOrdenCobro, OrdenCobro, TipoOrdenCobro } from '../tipos.js';

/** «Todos» se traduce a «sin filtro»: el parámetro no se envía. */
export type EstadoOrdenFiltro = 'todos' | EstadoOrdenCobro;
export type TipoOrdenFiltro = 'todos' | TipoOrdenCobro;

export type EstadoLiquidacion = Liquidacion['estado'];
export type EstadoLiquidacionFiltro = 'todos' | EstadoLiquidacion;

/**
 * Filtros del historial administrativo. Los días son `AAAA-MM-DD` inclusivos
 * en UTC; los identificadores ya llegan validados como UUID.
 */
export interface FiltrosOrdenesAdmin {
  estado?: EstadoOrdenCobro;
  tipo?: TipoOrdenCobro;
  usuarioId?: string;
  viajeId?: string;
  desde?: string;
  hasta?: string;
}

/**
 * Filtros del historial administrativo de liquidaciones. Los días son
 * `AAAA-MM-DD` inclusivos en UTC pero filtran `creadoEn`, no el período
 * liquidado; el conductor y el estado tampoco son obligatorios.
 */
export interface FiltrosLiquidaciones {
  conductorUsuarioId?: string;
  estado?: EstadoLiquidacion;
  desde?: string;
  hasta?: string;
}
