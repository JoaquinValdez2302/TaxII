import { infiniteQueryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarConductoresAdmin, listarUsuariosAdmin, listarVehiculosAdmin } from './api.js';
import type {
  FiltrosConductoresAdmin,
  FiltrosUsuariosAdmin,
  FiltrosVehiculosAdmin,
  ListaConductoresAdministracion,
  ListaUsuariosAdministracion,
  ListaVehiculosAdministracion
} from './tipos.js';

export const CLAVE_ADMIN = ['admin'] as const;

/** Prefijo de la cola: invalida todas las combinaciones de filtros de una vez. */
export const CLAVE_COLA_CONDUCTORES = [...CLAVE_ADMIN, 'conductores'] as const;
export const CLAVE_COLA_VEHICULOS = [...CLAVE_ADMIN, 'vehiculos'] as const;
export const CLAVE_COLA_USUARIOS = [...CLAVE_ADMIN, 'usuarios'] as const;

/** Los filtros forman parte de la clave: cada combinación tiene su propia cola. */
export const CLAVE_CONDUCTORES_ADMIN = (filtros: FiltrosConductoresAdmin) =>
  [...CLAVE_COLA_CONDUCTORES, filtros] as const;

export const CLAVE_VEHICULOS_ADMIN = (filtros: FiltrosVehiculosAdmin) =>
  [...CLAVE_COLA_VEHICULOS, filtros] as const;

export const CLAVE_USUARIOS_ADMIN = (filtros: FiltrosUsuariosAdmin) =>
  [...CLAVE_COLA_USUARIOS, filtros] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/** Cola de conductores: se refresca cada 15 s mientras la pestaña está visible. */
export function opcionesConductoresAdmin(filtros: FiltrosConductoresAdmin) {
  return infiniteQueryOptions({
    queryKey: CLAVE_CONDUCTORES_ADMIN(filtros),
    queryFn: ({ pageParam }): Promise<ListaConductoresAdministracion> =>
      listarConductoresAdmin({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false
  });
}

/** Cola de vehículos: mismo refresco automático que la de conductores. */
export function opcionesVehiculosAdmin(filtros: FiltrosVehiculosAdmin) {
  return infiniteQueryOptions({
    queryKey: CLAVE_VEHICULOS_ADMIN(filtros),
    queryFn: ({ pageParam }): Promise<ListaVehiculosAdministracion> =>
      listarVehiculosAdmin({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false
  });
}

/**
 * Listado de cuentas. No se refresca solo: un administrador puede estar por bloquear
 * una cuenta y el listado se actualiza con los filtros, «Actualizar» o una mutación.
 */
export function opcionesUsuariosAdmin(filtros: FiltrosUsuariosAdmin) {
  return infiniteQueryOptions({
    queryKey: CLAVE_USUARIOS_ADMIN(filtros),
    queryFn: ({ pageParam }): Promise<ListaUsuariosAdministracion> =>
      listarUsuariosAdmin({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}
