export { formatearFecha, formatearImporte, idCorto } from '../formato.js';

const FORMATO_PORCENTAJE = new Intl.NumberFormat('es-AR', {
  maximumFractionDigits: 2
});

/** Porcentaje legible para la comisión de la plataforma. */
export function formatearPorcentaje(valor: number): string {
  return `${FORMATO_PORCENTAJE.format(valor)} %`;
}
