import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarMisSolicitudes, listarOfertasConductor, obtenerSolicitud } from './api.js';

export const CLAVE_DESPACHO = ['despacho'] as const;
export const CLAVE_SOLICITUDES = [...CLAVE_DESPACHO, 'solicitudes'] as const;
export const CLAVE_SOLICITUD = (solicitudId: string) =>
  [...CLAVE_DESPACHO, 'solicitud', solicitudId] as const;
export const CLAVE_OFERTAS_CONDUCTOR = [...CLAVE_DESPACHO, 'ofertas', 'me'] as const;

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

/** Las ofertas vencen rápido: se refrescan cada 2,5 s mientras la pantalla está visible. */
export function opcionesOfertasConductor() {
  return queryOptions({
    queryKey: CLAVE_OFERTAS_CONDUCTOR,
    queryFn: listarOfertasConductor,
    staleTime: 0,
    retry: reintentarSoloRed,
    refetchInterval: 2500,
    refetchIntervalInBackground: false
  });
}
