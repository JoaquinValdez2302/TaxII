import type { PuntoDespacho } from '$lib/features/despacho/tipos.js';

const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
  timeStyle: 'short'
});

export function formatearFecha(valor: string): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return 'Fecha desconocida';
  }
  return FORMATO_FECHA.format(fecha);
}

/** Usa la dirección cuando existe; si no, las coordenadas del punto. */
export function resumenPunto(punto: PuntoDespacho): string {
  const direccion = punto.direccion?.trim();
  return direccion ? direccion : `${punto.latitud}, ${punto.longitud}`;
}

/** Identificador corto para las tarjetas; el UUID completo queda en el `title`. */
export function idCorto(id: string): string {
  return id.slice(0, 8);
}
