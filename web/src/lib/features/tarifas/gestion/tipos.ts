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
export type { EstadoOrdenCobro, OrdenCobro, TipoOrdenCobro } from '../tipos.js';

/** «Todos» se traduce a «sin filtro»: el parámetro no se envía. */
export type EstadoOrdenFiltro = 'todos' | EstadoOrdenCobro;
export type TipoOrdenFiltro = 'todos' | TipoOrdenCobro;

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
