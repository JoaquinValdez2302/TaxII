import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { CLAVE_TARIFAS } from '../../queries.js';
import { CLAVE_TARIFAS_ADMIN } from '../queries.js';
import type { FiltrosLiquidaciones, RespuestaLiquidaciones } from '../tipos.js';
import { listarLiquidacionesAdmin, listarMisLiquidaciones, obtenerLiquidacion } from './api.js';

/** Prefijo del historial: invalida todas las combinaciones de filtros de una vez. */
export const CLAVE_LIQUIDACIONES_ADMIN = [...CLAVE_TARIFAS_ADMIN, 'liquidaciones'] as const;

/** Los filtros forman parte de la clave: cada combinación tiene su propio historial. */
export const CLAVE_LISTA_LIQUIDACIONES_ADMIN = (filtros: FiltrosLiquidaciones) =>
  [...CLAVE_LIQUIDACIONES_ADMIN, filtros] as const;

/**
 * Historial propio del conductor. No comparte prefijo con el administrativo:
 * cada rol consulta su endpoint y nunca se mezclan en caché.
 */
export const CLAVE_MIS_LIQUIDACIONES = [...CLAVE_TARIFAS, 'mis-liquidaciones'] as const;

/** Detalle y líneas de una liquidación concreta. */
export const CLAVE_LIQUIDACION = (liquidacionId: string) =>
  [...CLAVE_TARIFAS, 'liquidacion', liquidacionId] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/** Historial administrativo paginado por cursor-desplazamiento. */
export function opcionesLiquidacionesAdmin(filtros: FiltrosLiquidaciones) {
  return infiniteQueryOptions({
    queryKey: CLAVE_LISTA_LIQUIDACIONES_ADMIN(filtros),
    queryFn: ({ pageParam }): Promise<RespuestaLiquidaciones> =>
      listarLiquidacionesAdmin({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed
  });
}

/** Detalle con líneas; se consulta sólo cuando la tarjeta las despliega. */
export function opcionesLiquidacion(liquidacionId: string) {
  return queryOptions({
    queryKey: CLAVE_LIQUIDACION(liquidacionId),
    queryFn: () => obtenerLiquidacion(liquidacionId),
    staleTime: 10_000,
    retry: reintentarSoloRed
  });
}

/**
 * Liquidaciones propias paginadas por cursor-desplazamiento. La frescura es de
 * 15 s porque el pago simulado lo confirma un operador desde otra pantalla:
 * no hay SSE para liquidaciones.
 */
export function opcionesMisLiquidaciones() {
  return infiniteQueryOptions({
    queryKey: CLAVE_MIS_LIQUIDACIONES,
    queryFn: ({ pageParam }): Promise<RespuestaLiquidaciones> =>
      listarMisLiquidaciones({ cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}
