import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarPasajerosViaje, obtenerViaje, obtenerViajeActivo } from './api.js';

export const CLAVE_VIAJES = ['viajes'] as const;
export const CLAVE_VIAJE_ACTIVO = [...CLAVE_VIAJES, 'activo'] as const;
export const CLAVE_VIAJE = (viajeId: string) => [...CLAVE_VIAJES, 'detalle', viajeId] as const;
export const CLAVE_PASAJEROS_VIAJE = (viajeId: string) =>
  [...CLAVE_VIAJES, 'pasajeros', viajeId] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/**
 * Viaje activo del usuario. Se refresca cada cinco segundos mientras la pantalla está
 * visible: es la consulta que decide si hay viaje en curso, y lo que la cambia pasa del otro
 * lado del mostrador —el chofer acepta, el operador cancela—, así que esperar a que el
 * usuario recargue era la diferencia entre una pantalla viva y una foto.
 */
export function opcionesViajeActivo() {
  return queryOptions({
    queryKey: CLAVE_VIAJE_ACTIVO,
    queryFn: obtenerViajeActivo,
    staleTime: 0,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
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

/**
 * Participantes del viaje compartido. Diez segundos de frescura: el listado lo comparten el
 * principal, los acompañantes y la operación, y la incorporación lo invalida al confirmarse.
 */
export function opcionesPasajerosViaje(viajeId: string) {
  return queryOptions({
    queryKey: CLAVE_PASAJEROS_VIAJE(viajeId),
    queryFn: () => listarPasajerosViaje(viajeId),
    staleTime: 10_000,
    retry: reintentarSoloRed,
    enabled: Boolean(viajeId)
  });
}
