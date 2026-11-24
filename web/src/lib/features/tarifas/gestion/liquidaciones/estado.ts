import type { EstadoLiquidacion, EstadoLiquidacionFiltro, FiltrosLiquidaciones } from './tipos.js';

/** Etiquetas del estado de una liquidación. */
export const ETIQUETAS_ESTADO_LIQUIDACION: Record<EstadoLiquidacion, string> = {
  pendiente: 'Pendiente',
  liquidada: 'Liquidada'
};

export const CLASES_ESTADO_LIQUIDACION: Record<EstadoLiquidacion, string> = {
  pendiente: 'border-amber-200 bg-amber-50 text-amber-900',
  liquidada: 'border-emerald-200 bg-emerald-50 text-emerald-800'
};

export const OPCIONES_ESTADO_LIQUIDACION_FILTRO: {
  valor: EstadoLiquidacionFiltro;
  etiqueta: string;
}[] = [
  { valor: 'todos', etiqueta: 'Todas' },
  { valor: 'pendiente', etiqueta: ETIQUETAS_ESTADO_LIQUIDACION.pendiente },
  { valor: 'liquidada', etiqueta: ETIQUETAS_ESTADO_LIQUIDACION.liquidada }
];

export function hayFiltrosLiquidaciones(filtros: FiltrosLiquidaciones): boolean {
  return Boolean(filtros.conductorUsuarioId || filtros.estado || filtros.desde || filtros.hasta);
}

interface TextoVacio {
  titulo: string;
  descripcion: string;
}

/** Texto del listado vacío según el filtro que esté aplicado. */
export function vacioLiquidaciones(filtros: FiltrosLiquidaciones): TextoVacio {
  if (hayFiltrosLiquidaciones(filtros)) {
    return {
      titulo: 'No hay liquidaciones que coincidan con los filtros',
      descripcion: 'Cambiá el conductor, el estado o los días, o limpiá los filtros.'
    };
  }
  return {
    titulo: 'Todavía no hay liquidaciones registradas',
    descripcion:
      'Cuando se liquide un período de un conductor, la liquidación va a aparecer en este historial.'
  };
}

/** Una liquidación recién creada siempre queda pendiente de pago. */
export function admitePago(estado: EstadoLiquidacion): boolean {
  return estado === 'pendiente';
}
