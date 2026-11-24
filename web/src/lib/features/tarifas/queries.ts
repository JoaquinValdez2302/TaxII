import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import { listarMetodosPago, listarPagosPasajero } from './api.js';
import type { FiltrosHistorialPagos } from './tipos.js';

export const CLAVE_TARIFAS = ['tarifas'] as const;
export const CLAVE_METODOS_PAGO = [...CLAVE_TARIFAS, 'metodos-pago'] as const;
export const CLAVE_PAGOS = [...CLAVE_TARIFAS, 'pagos'] as const;

/** Los filtros forman parte de la clave: cada combinación tiene su propio historial. */
export const CLAVE_HISTORIAL_PAGOS = (filtros: FiltrosHistorialPagos) =>
  [...CLAVE_PAGOS, filtros] as const;

function reintentarSoloRed(intentos: number, error: unknown): boolean {
  // Los errores HTTP ya están normalizados; sólo reintentamos fallas de red.
  if (esErrorApi(error)) {
    return error.esDeRed && intentos < 1;
  }
  return intentos < 1;
}

/** Métodos activos del pasajero. El listado cambia poco: 15 s de frescura. */
export function opcionesMetodosPago() {
  return queryOptions({
    queryKey: CLAVE_METODOS_PAGO,
    queryFn: listarMetodosPago,
    staleTime: 15_000,
    retry: reintentarSoloRed
  });
}

/** Historial de pagos por cursor; el tamaño de página lo fija el llamador. */
export function opcionesHistorialPagos(filtros: FiltrosHistorialPagos) {
  return infiniteQueryOptions({
    queryKey: CLAVE_HISTORIAL_PAGOS(filtros),
    queryFn: ({ pageParam }) => listarPagosPasajero({ ...filtros, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultimaPagina) => ultimaPagina.siguienteCursor,
    staleTime: 10_000,
    retry: reintentarSoloRed
  });
}
