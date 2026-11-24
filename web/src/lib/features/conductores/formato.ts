import type { ViajeHistorial } from './tipos.js';

const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium',
  timeStyle: 'short'
});

/** Fecha y hora en es-AR; nunca muestra el valor ISO crudo. */
export function formatearFecha(valor: string): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return 'Fecha desconocida';
  }
  return FORMATO_FECHA.format(fecha);
}

/** Usa la dirección cuando existe; si no, las coordenadas del punto. */
export function resumenPunto(punto: ViajeHistorial['origen']): string {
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

/** Texto accesible para un puntaje de 1 a 5. */
export function descripcionPuntaje(puntaje: number): string {
  return `${puntaje} de 5 estrellas`;
}
