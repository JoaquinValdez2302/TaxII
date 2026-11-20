import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import {
  listarCalificacionesCliente,
  listarDireccionesFrecuentes,
  listarHistorialViajes,
  obtenerEstadoCuentaCliente,
  obtenerPerfilCliente,
  obtenerPreferenciasCliente
} from './api.js';

export const CLAVE_CLIENTES = ['clientes'] as const;
export const CLAVE_PERFIL_CLIENTE = [...CLAVE_CLIENTES, 'me'] as const;
export const CLAVE_ESTADO_CUENTA = [...CLAVE_CLIENTES, 'estado-cuenta'] as const;
export const CLAVE_DIRECCIONES = [...CLAVE_CLIENTES, 'direcciones'] as const;
export const CLAVE_PREFERENCIAS = [...CLAVE_CLIENTES, 'preferencias'] as const;
export const CLAVE_HISTORIAL_VIAJES = [...CLAVE_CLIENTES, 'viajes'] as const;
export const CLAVE_CALIFICACIONES_CLIENTE = [...CLAVE_CLIENTES, 'calificaciones'] as const;

export function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

export function opcionesPerfilCliente() {
  return queryOptions({
    queryKey: CLAVE_PERFIL_CLIENTE,
    queryFn: obtenerPerfilCliente,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesEstadoCuentaCliente() {
  return queryOptions({
    queryKey: CLAVE_ESTADO_CUENTA,
    queryFn: obtenerEstadoCuentaCliente,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesDireccionesFrecuentes() {
  return queryOptions({
    queryKey: CLAVE_DIRECCIONES,
    queryFn: listarDireccionesFrecuentes,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesPreferenciasCliente() {
  return queryOptions({
    queryKey: CLAVE_PREFERENCIAS,
    queryFn: obtenerPreferenciasCliente,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesHistorialViajes() {
  return infiniteQueryOptions({
    queryKey: CLAVE_HISTORIAL_VIAJES,
    queryFn: ({ pageParam }) => listarHistorialViajes({ limite: 20, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesCalificacionesCliente() {
  return queryOptions({
    queryKey: CLAVE_CALIFICACIONES_CLIENTE,
    queryFn: () => listarCalificacionesCliente(50),
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}
