const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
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
