import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarOrdenesAdmin, obtenerParametros } from './api.js';
import type { FiltrosOrdenesAdmin, RespuestaOrdenesAdministracion } from './tipos.js';

export const CLAVE_TARIFAS_ADMIN = ['tarifas', 'admin'] as const;
export const CLAVE_PARAMETROS_ADMIN = [...CLAVE_TARIFAS_ADMIN, 'parametros'] as const;

/** Prefijo del historial: invalida todas las combinaciones de filtros de una vez. */
export const CLAVE_ORDENES_ADMIN = [...CLAVE_TARIFAS_ADMIN, 'ordenes'] as const;

/** Los filtros forman parte de la clave: cada combinación tiene su propio historial. */
export const CLAVE_LISTA_ORDENES_ADMIN = (filtros: FiltrosOrdenesAdmin) =>
  [...CLAVE_ORDENES_ADMIN, filtros] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

function reintentarParametros(intentos: number, error: unknown): boolean {
  // Un 503 TARIFA_NO_DISPONIBLE no cambia por reintentar: falta una versión.
  if (esErrorApi(error) && error.estado === 503) {
    return false;
  }
  return reintentarSoloRed(intentos, error);
}

/** Versión vigente de los parámetros; el reemplazo es poco frecuente: 30 s. */
export function opcionesParametrosAdmin() {
  return queryOptions({
    queryKey: CLAVE_PARAMETROS_ADMIN,
    queryFn: obtenerParametros,
    staleTime: 30_000,
    retry: reintentarParametros
  });
}

/** Historial financiero administrativo paginado por cursor-desplazamiento. */
export function opcionesOrdenesAdmin(filtros: FiltrosOrdenesAdmin) {
  return infiniteQueryOptions({
    queryKey: CLAVE_LISTA_ORDENES_ADMIN(filtros),
    queryFn: ({ pageParam }): Promise<RespuestaOrdenesAdministracion> =>
      listarOrdenesAdmin({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed
  });
}
