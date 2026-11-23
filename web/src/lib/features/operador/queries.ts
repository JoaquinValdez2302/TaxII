import { infiniteQueryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarSolicitudesOperacion, listarViajesOperacion } from './api.js';
import type {
  FiltrosSolicitudesOperacion,
  FiltrosViajesOperacion,
  ListaSolicitudesOperacion,
  ListaViajesOperacion
} from './tipos.js';

export const CLAVE_OPERADOR = ['operador'] as const;

/** La página activa forma parte de la clave: cambiar de pestaña no mezcla colas. */
export const CLAVE_VIAJES_OPERACION = (filtros: FiltrosViajesOperacion) =>
  [...CLAVE_OPERADOR, 'viajes', filtros] as const;

export const CLAVE_SOLICITUDES_OPERACION = (filtros: FiltrosSolicitudesOperacion) =>
  [...CLAVE_OPERADOR, 'solicitudes', filtros] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/** Cola de viajes: se refresca cada 15 s mientras la pestaña está visible. */
export function opcionesViajesOperacion(filtros: FiltrosViajesOperacion) {
  return infiniteQueryOptions({
    queryKey: CLAVE_VIAJES_OPERACION(filtros),
    queryFn: ({ pageParam }): Promise<ListaViajesOperacion> =>
      listarViajesOperacion({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false
  });
}

/** Cola de solicitudes: mismo refresco automático que la de viajes. */
export function opcionesSolicitudesOperacion(filtros: FiltrosSolicitudesOperacion) {
  return infiniteQueryOptions({
    queryKey: CLAVE_SOLICITUDES_OPERACION(filtros),
    queryFn: ({ pageParam }): Promise<ListaSolicitudesOperacion> =>
      listarSolicitudesOperacion({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false
  });
}
