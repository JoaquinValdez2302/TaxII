import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import {
  listarCalificacionesConductor,
  listarDocumentosConductor,
  listarHistorialConductor,
  listarRevisionesConductor,
  listarVehiculosConductor,
  obtenerPerfilConductor
} from './api.js';

export const CLAVE_CONDUCTORES = ['conductores'] as const;
export const CLAVE_PERFIL_CONDUCTOR = [...CLAVE_CONDUCTORES, 'me'] as const;
export const CLAVE_VEHICULOS_CONDUCTOR = [...CLAVE_CONDUCTORES, 'vehiculos'] as const;
export const CLAVE_DOCUMENTOS_CONDUCTOR = [...CLAVE_CONDUCTORES, 'documentos'] as const;
export const CLAVE_REVISIONES_CONDUCTOR = [...CLAVE_CONDUCTORES, 'revisiones'] as const;
export const CLAVE_HISTORIAL_CONDUCTOR = [...CLAVE_CONDUCTORES, 'historial'] as const;
export const CLAVE_CALIFICACIONES_CONDUCTOR = [...CLAVE_CONDUCTORES, 'calificaciones'] as const;

export function reintentarSoloRed(intentos: number, error: unknown): boolean {
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

export function opcionesPerfilConductor() {
  return queryOptions({
    queryKey: CLAVE_PERFIL_CONDUCTOR,
    queryFn: obtenerPerfilConductor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesVehiculosConductor() {
  return queryOptions({
    queryKey: CLAVE_VEHICULOS_CONDUCTOR,
    queryFn: listarVehiculosConductor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesDocumentosConductor() {
  return queryOptions({
    queryKey: CLAVE_DOCUMENTOS_CONDUCTOR,
    queryFn: listarDocumentosConductor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesRevisionesConductor() {
  return queryOptions({
    queryKey: CLAVE_REVISIONES_CONDUCTOR,
    queryFn: listarRevisionesConductor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesCalificacionesConductor() {
  return queryOptions({
    queryKey: CLAVE_CALIFICACIONES_CONDUCTOR,
    queryFn: listarCalificacionesConductor,
    staleTime: 30_000,
    retry: reintentarSoloRed
  });
}

export function opcionesHistorialConductor() {
  return infiniteQueryOptions({
    queryKey: CLAVE_HISTORIAL_CONDUCTOR,
    queryFn: ({ pageParam }) => listarHistorialConductor({ limite: 20, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}
