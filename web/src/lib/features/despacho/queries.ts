import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarMisSolicitudes, obtenerSolicitud, obtenerViajeActivo } from './api.js';

export const CLAVE_DESPACHO = ['despacho'] as const;
export const CLAVE_SOLICITUDES = [...CLAVE_DESPACHO, 'solicitudes'] as const;
export const CLAVE_SOLICITUD = (solicitudId: string) =>
  [...CLAVE_DESPACHO, 'solicitud', solicitudId] as const;
export const CLAVE_VIAJE_ACTIVO = ['viajes', 'activo'] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

export function opcionesMisSolicitudes() {
  return queryOptions({
    queryKey: CLAVE_SOLICITUDES,
    queryFn: listarMisSolicitudes,
    staleTime: 10_000,
    retry: reintentarSoloRed
  });
}

export function opcionesSolicitud(solicitudId: string) {
  return queryOptions({
    queryKey: CLAVE_SOLICITUD(solicitudId),
    queryFn: () => obtenerSolicitud(solicitudId),
    staleTime: 0,
    retry: reintentarSoloRed
  });
}

export function opcionesViajeActivo() {
  return queryOptions({
    queryKey: CLAVE_VIAJE_ACTIVO,
    queryFn: obtenerViajeActivo,
    staleTime: 0,
    retry: reintentarSoloRed
  });
}
