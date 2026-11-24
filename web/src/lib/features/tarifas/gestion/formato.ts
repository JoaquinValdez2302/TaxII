export { formatearFecha, formatearImporte, idCorto } from '../formato.js';

const FORMATO_PORCENTAJE = new Intl.NumberFormat('es-AR', {
  maximumFractionDigits: 2
});

/** Porcentaje legible para la comisión de la plataforma. */
export function formatearPorcentaje(valor: number): string {
  return `${FORMATO_PORCENTAJE.format(valor)} %`;
}

const FORMATO_DIA = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC'
});

/**
 * Día `AAAA-MM-DD` en formato local. Se interpreta como medianoche UTC y se
 * formatea en UTC para no correr la fecha en husos negativos.
 */
export function formatearDia(valor: string): string {
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(fecha.getTime())) {
    return valor;
  }
  return FORMATO_DIA.format(fecha);
}

/** Período inclusivo de una liquidación; un solo día no repite la fecha. */
export function formatearPeriodo(desde: string, hasta: string): string {
  return desde === hasta ? formatearDia(desde) : `${formatearDia(desde)} – ${formatearDia(hasta)}`;
}
