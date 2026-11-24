import type {
  EstadoOrdenCobro,
  MetodoPago,
  MotivoEstadoOrden,
  ReglaReparto,
  TipoOrdenCobro,
  TokenSimulado
} from './tipos.js';

/** Etiquetas de las órdenes de cobro, en lenguaje del pasajero. */
export const ETIQUETAS_ESTADO_ORDEN: Record<EstadoOrdenCobro, string> = {
  pendiente: 'Pendiente',
  autorizada: 'Autorizada',
  capturada: 'Pagada',
  reintegrada_parcial: 'Reintegro parcial',
  reintegrada_total: 'Reintegrada',
  cancelada: 'Cancelada'
};

export const CLASES_ESTADO_ORDEN: Record<EstadoOrdenCobro, string> = {
  pendiente: 'border-amber-200 bg-amber-50 text-amber-900',
  autorizada: 'border-sky-200 bg-sky-50 text-sky-800',
  capturada: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  reintegrada_parcial: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  reintegrada_total: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  cancelada: 'border-muted bg-muted text-muted-foreground'
};

export const ETIQUETAS_TIPO_ORDEN: Record<TipoOrdenCobro, string> = {
  viaje: 'Viaje',
  cancelacion: 'Cargo por cancelación'
};

/** Etiqueta breve del tipo de orden dentro del detalle del viaje. */
export const ETIQUETAS_TIPO_ORDEN_VIAJE: Record<TipoOrdenCobro, string> = {
  viaje: 'Viaje',
  cancelacion: 'Cancelación'
};

/** El backend sólo usa `partes_iguales`; se muestra en lenguaje del pasajero. */
export const ETIQUETAS_REGLA_REPARTO: Record<ReglaReparto, string> = {
  partes_iguales: 'Partes iguales entre pasajeros'
};

/** Motivo del último intento fallido de una orden todavía pendiente. */
export const ETIQUETAS_MOTIVO_ESTADO: Record<MotivoEstadoOrden, string> = {
  SIN_METODO_PAGO: 'Sin método de pago',
  PAGO_RECHAZADO: 'Pago rechazado',
  CAPTURA_NO_DISPONIBLE: 'Captura no disponible'
};

const ETIQUETAS_MARCA: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  simulada: 'Tarjeta de rechazo'
};

/** La marca sale del token canjeado; una desconocida se muestra tal cual. */
export function etiquetaMarca(marca: string): string {
  return ETIQUETAS_MARCA[marca] ?? marca;
}

/** Texto del método en el selector de pago: marca, últimos cuatro, alias y estado. */
export function etiquetaMetodoPago(metodo: MetodoPago): string {
  const alias = metodo.alias ? ` · ${metodo.alias}` : '';
  const predeterminado = metodo.predeterminado ? ' · Predeterminado' : '';
  return `${etiquetaMarca(metodo.marca)} ···· ${metodo.ultimos4}${alias}${predeterminado}`;
}

/** Opciones del selector de tarjeta simulada, con la etiqueta ya legible. */
export const OPCIONES_TOKEN_SIMULADO: { valor: TokenSimulado; etiqueta: string }[] = [
  { valor: 'tok_visa_4242', etiqueta: 'Visa simulada · 4242' },
  { valor: 'tok_mastercard_5555', etiqueta: 'Mastercard simulada · 5555' },
  { valor: 'tok_rechazo_0000', etiqueta: 'Tarjeta de rechazo · 0000' }
];
