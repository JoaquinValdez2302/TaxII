import { esErrorApi } from '$lib/api/errores.js';

export { detalleDeError, erroresCampoDe, mensajeDeError } from '../errores.js';

export function codigoDeError(error: unknown): string | undefined {
  return esErrorApi(error) ? error.codigo : undefined;
}

/** El servidor no tiene ninguna versión activa de los parámetros. */
export function esTarifaNoDisponible(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 503 && error.codigo === 'TARIFA_NO_DISPONIBLE';
}

const CONFLICTOS_PARAMETROS = new Set([
  'PARAMETROS_TARIFA_EN_CONFLICTO',
  'CLAVE_IDEMPOTENCIA_REUTILIZADA'
]);

/** 409 que merece un aviso propio: otro administrador cambió la versión o la clave. */
export function esConflictoDeParametros(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409 && CONFLICTOS_PARAMETROS.has(error.codigo);
}

/** Todo 409 de un reintegro explica por qué la orden no lo admite o por qué el importe no sirve. */
export function esConflictoDeReintegro(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409;
}

/**
 * Los 409 del alta de una liquidación compiten con el estado del período
 * (solapamiento, órdenes ya liquidadas, monedas, desactualización o clave).
 */
export function esConflictoDeLiquidacion(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 409;
}

/** El período no existe en el calendario, está invertido o supera los 366 días. */
export function esPeriodoInvalido(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 400 && error.codigo === 'PERIODO_INVALIDO';
}

/**
 * Explicación accionable para los códigos de conflicto del alta. El mensaje
 * del servidor sigue siendo la fuente principal; esto sólo agrega el «qué
 * hacer» que el contrato no detalla.
 */
export function pistaDeLiquidacion(error: unknown): string | undefined {
  switch (codigoDeError(error)) {
    case 'PERIODO_SOLAPADO':
      return 'Ya hay otra liquidación del mismo conductor que se superpone con ese período.';
    case 'SIN_ORDENES_LIQUIDABLES':
      return 'El período no tiene órdenes de viaje capturadas y sin liquidar para ese conductor.';
    case 'MONEDA_INCONSISTENTE':
      return 'Las órdenes del período usan monedas distintas y no se pueden liquidar juntas.';
    case 'LIQUIDACION_DESACTUALIZADA':
      return 'Una orden cambió mientras se calculaba la liquidación. Volvé a intentarlo.';
    case 'CLAVE_IDEMPOTENCIA_REUTILIZADA':
      return 'La clave de idempotencia ya se usó con otros datos; el próximo intento usará una clave nueva.';
    default:
      return undefined;
  }
}
