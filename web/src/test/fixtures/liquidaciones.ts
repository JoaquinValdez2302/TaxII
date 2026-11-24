import type { LineaLiquidacion, Liquidacion } from '$lib/features/tarifas/gestion/tipos.js';

export const CONDUCTOR_LIQUIDACION_ID = '22222222-2222-4222-8222-222222222222';
export const OPERADOR_LIQUIDACION_ID = '44444444-4444-4444-8444-444444444444';
export const LIQUIDACION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const LIQUIDACION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const LINEA_A = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
export const ORDEN_LIQUIDADA_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const VIAJE_LIQUIDADO_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

export function crearLiquidacion(overrides: Partial<Liquidacion> = {}): Liquidacion {
  return {
    id: LIQUIDACION_A,
    conductorUsuarioId: CONDUCTOR_LIQUIDACION_ID,
    desde: '2026-11-01',
    hasta: '2026-11-21',
    estado: 'pendiente',
    moneda: 'ARS',
    totalBruto: 2035,
    comision: 407,
    totalNeto: 1628,
    cantidadOrdenes: 1,
    referencia: null,
    creadoPor: OPERADOR_LIQUIDACION_ID,
    creadoEn: '2026-11-21T12:20:00.000Z',
    actualizadoEn: '2026-11-21T12:20:00.000Z',
    liquidadaEn: null,
    liquidadaPor: null,
    ...overrides
  };
}

export function crearLineaLiquidacion(overrides: Partial<LineaLiquidacion> = {}): LineaLiquidacion {
  return {
    id: LINEA_A,
    liquidacionId: LIQUIDACION_A,
    ordenId: ORDEN_LIQUIDADA_ID,
    viajeId: VIAJE_LIQUIDADO_ID,
    importe: 2035,
    moneda: 'ARS',
    comision: 407,
    neto: 1628,
    capturadoEn: '2026-11-21T12:10:00.000Z',
    ...overrides
  };
}
