import {
  CLASES_ESTADO_ORDEN,
  ETIQUETAS_ESTADO_ORDEN,
  ETIQUETAS_MOTIVO_ESTADO,
  ETIQUETAS_TIPO_ORDEN
} from '../estado.js';
import type { EstadoOrdenCobro } from '../tipos.js';
import type { EstadoOrdenFiltro, FiltrosOrdenesAdmin, TipoOrdenFiltro } from './tipos.js';

/** Las mismas etiquetas y colores que ve el pasajero en su historial. */
export {
  CLASES_ESTADO_ORDEN,
  ETIQUETAS_ESTADO_ORDEN,
  ETIQUETAS_MOTIVO_ESTADO,
  ETIQUETAS_TIPO_ORDEN
};

const ESTADOS_ORDEN: EstadoOrdenCobro[] = [
  'pendiente',
  'autorizada',
  'capturada',
  'reintegrada_parcial',
  'reintegrada_total',
  'cancelada'
];

export const OPCIONES_ESTADO_ORDEN_FILTRO: { valor: EstadoOrdenFiltro; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  ...ESTADOS_ORDEN.map((estado) => ({ valor: estado, etiqueta: ETIQUETAS_ESTADO_ORDEN[estado] }))
];

export const OPCIONES_TIPO_ORDEN_FILTRO: { valor: TipoOrdenFiltro; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'viaje', etiqueta: ETIQUETAS_TIPO_ORDEN.viaje },
  { valor: 'cancelacion', etiqueta: ETIQUETAS_TIPO_ORDEN.cancelacion }
];

const ESTADOS_REINTEGRABLES: EstadoOrdenCobro[] = ['capturada', 'reintegrada_parcial'];

/** Sólo una orden cobrada y con saldo admiten un reintegro. */
export function admiteReintegro(estado: EstadoOrdenCobro): boolean {
  return ESTADOS_REINTEGRABLES.includes(estado);
}

/** Saldo reintegrable en unidades monetarias, sin negativos por redondeo. */
export function saldoReintegrable(importe: number, reintegrado: number): number {
  return Math.max(0, Math.round((importe - reintegrado) * 100) / 100);
}

export function hayFiltrosOrdenes(filtros: FiltrosOrdenesAdmin): boolean {
  return Boolean(
    filtros.estado ||
    filtros.tipo ||
    filtros.usuarioId ||
    filtros.viajeId ||
    filtros.desde ||
    filtros.hasta
  );
}

interface TextoVacio {
  titulo: string;
  descripcion: string;
}

/** Texto del listado vacío según el filtro que esté aplicado. */
export function vacioOrdenes(filtros: FiltrosOrdenesAdmin): TextoVacio {
  if (hayFiltrosOrdenes(filtros)) {
    return {
      titulo: 'No hay órdenes que coincidan con los filtros',
      descripcion:
        'Cambiá el estado, el tipo, los identificadores o los días, o limpiá los filtros.'
    };
  }
  return {
    titulo: 'Todavía no hay órdenes registradas',
    descripcion:
      'Cuando se cobre un viaje o un cargo por cancelación, la orden va a aparecer en este historial.'
  };
}
