import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { contarConductoresCercanos, obtenerPosicionVigente } from './api.js';
import type { FiltrosConteoCercanos } from './tipos.js';

export const CLAVE_UBICACION = ['ubicacion'] as const;
export const CLAVE_POSICION_ACTUAL = [...CLAVE_UBICACION, 'me'] as const;
/**
 * La clave incluye el punto redondeado y no el exacto: mover el pin unos metros no cambia
 * cuántos choferes hay cerca, y así arrastrar el marcador no dispara una consulta por píxel.
 * Cuatro decimales son unos once metros.
 */
export const CLAVE_CONTEO_CERCANOS = (filtros: FiltrosConteoCercanos) =>
  [
    ...CLAVE_UBICACION,
    'conteo',
    filtros.latitud.toFixed(4),
    filtros.longitud.toFixed(4),
    filtros.tipoVehiculo ?? 'cualquiera',
    filtros.plazas ?? 1,
    filtros.accesible ?? false
  ] as const;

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

/**
 * Conteo de conductores cerca de un punto. Diez segundos de frescura y refresco periódico
 * mientras la pantalla está visible: los choferes se mueven y se desconectan, y el número
 * tiene que seguir siendo cierto si el pasajero se queda mirando el mapa.
 */
export function opcionesConteoCercanos(filtros: FiltrosConteoCercanos | null) {
  const consultados = filtros ?? { latitud: 0, longitud: 0 };
  return queryOptions({
    queryKey: CLAVE_CONTEO_CERCANOS(consultados),
    queryFn: ({ signal }) => contarConductoresCercanos(consultados, { signal }),
    enabled: filtros !== null,
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: reintentarSoloRed
  });
}

export function opcionesPosicionActual() {
  return queryOptions({
    queryKey: CLAVE_POSICION_ACTUAL,
    queryFn: obtenerPosicionONula,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}
