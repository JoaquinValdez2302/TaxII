import type { EstadoPasajeroViaje, EstadoViaje } from './tipos.js';

export const ETIQUETAS_ESTADO_VIAJE: Record<EstadoViaje, string> = {
  asignado: 'Conductor asignado',
  arribado: 'Conductor en el punto de origen',
  en_curso: 'Viaje en curso',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado'
};

export const CLASES_ESTADO_VIAJE: Record<EstadoViaje, string> = {
  asignado: 'border-sky-200 bg-sky-50 text-sky-800',
  arribado: 'border-amber-200 bg-amber-50 text-amber-900',
  en_curso: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  finalizado: 'border-muted bg-muted text-muted-foreground',
  cancelado: 'border-destructive/30 bg-destructive/10 text-destructive'
};

/** Estado de la participación de cada pasajero en la variante C. */
export const ETIQUETAS_ESTADO_PASAJERO: Record<EstadoPasajeroViaje, string> = {
  activo: 'Activo',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado'
};

export const CLASES_ESTADO_PASAJERO: Record<EstadoPasajeroViaje, string> = {
  activo: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  finalizado: 'border-muted bg-muted text-muted-foreground',
  cancelado: 'border-destructive/30 bg-destructive/10 text-destructive'
};
