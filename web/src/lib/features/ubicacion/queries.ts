import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { obtenerPosicionVigente } from './api.js';

export const CLAVE_UBICACION = ['ubicacion'] as const;
export const CLAVE_POSICION_ACTUAL = [...CLAVE_UBICACION, 'me'] as const;

export function reintentarSoloRed(intentos: number, error: unknown): boolean {
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/**
 * `GET /ubicaciones/conductores/me` responde 404 cuando el conductor todavía no
 * reportó una posición. Para la pantalla eso es un estado vacío, no un error.
 */
export async function obtenerPosicionONula() {
  try {
    return await obtenerPosicionVigente();
  } catch (error) {
    if (esErrorApi(error) && error.estado === 404) {
      return null;
    }
    throw error;
  }
}

export function opcionesPosicionActual() {
  return queryOptions({
    queryKey: CLAVE_POSICION_ACTUAL,
    queryFn: obtenerPosicionONula,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}
