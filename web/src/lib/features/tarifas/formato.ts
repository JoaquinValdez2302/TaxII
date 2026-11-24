const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium',
  timeStyle: 'short'
});

/** Fecha y hora en formato es-AR; nunca expone el valor ISO crudo. */
export function formatearFecha(valor: string): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return 'Fecha desconocida';
  }
  return FORMATO_FECHA.format(fecha);
}

/** Importe con la moneda que informa el backend (`ARS` en este corte). */
export function formatearImporte(importe: number, moneda: string): string {
  try {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: moneda }).format(importe);
  } catch {
    return `${moneda} ${importe}`;
  }
}

/** Identificador corto para las tarjetas; el UUID completo queda en el `title`. */
export function idCorto(id: string): string {
  return id.slice(0, 8);
}
