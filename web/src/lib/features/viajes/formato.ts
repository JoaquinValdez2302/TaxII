import type { PuntoDespacho } from './tipos.js';

/** Usa la dirección cuando existe; si no, las coordenadas del punto. */
export function resumenPunto(punto: PuntoDespacho): string {
  const direccion = punto.direccion?.trim();
  return direccion ? direccion : `${punto.latitud}, ${punto.longitud}`;
}

export function formatearDistancia(metros: number): string {
  return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
}

export function formatearDuracion(segundos: number): string {
  if (segundos < 60) {
    return `${Math.round(segundos)} s`;
  }
  return `${Math.round(segundos / 60)} min`;
}

/** Identificador corto para las tarjetas; el UUID completo queda en el `title`. */
export function idCorto(id: string): string {
  return id.slice(0, 8);
}
