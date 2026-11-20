import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { obtenerViaje, obtenerViajeActivo } from './api.js';

export const CLAVE_VIAJES = ['viajes'] as const;
export const CLAVE_VIAJE_ACTIVO = [...CLAVE_VIAJES, 'activo'] as const;
export const CLAVE_VIAJE = (viajeId: string) => [...CLAVE_VIAJES, 'detalle', viajeId] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

export function opcionesViajeActivo() {
  return queryOptions({
    queryKey: CLAVE_VIAJE_ACTIVO,
    queryFn: obtenerViajeActivo,
    staleTime: 0,
    retry: reintentarSoloRed
  });
}

export function opcionesViaje(viajeId: string) {
  return queryOptions({
    queryKey: CLAVE_VIAJE(viajeId),
    queryFn: () => obtenerViaje(viajeId),
    staleTime: 0,
    retry: reintentarSoloRed
  });
}
