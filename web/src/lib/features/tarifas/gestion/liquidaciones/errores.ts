import { esErrorApi } from '$lib/api/errores.js';

export { codigoDeError, detalleDeError, mensajeDeError } from '../errores.js';

/**
 * `404 LIQUIDACION_NO_ENCONTRADA`: la liquidación no existe. Para un conductor
 * también es la respuesta de una liquidación que no es suya cuando el backend
 * prefiere no revelar que existe.
 */
export function esLiquidacionNoEncontrada(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 404 && error.codigo === 'LIQUIDACION_NO_ENCONTRADA';
}

/** `403 LIQUIDACION_AJENA`: la liquidación existe, pero es de otro conductor. */
export function esLiquidacionAjena(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 403 && error.codigo === 'LIQUIDACION_AJENA';
}

/**
 * Título del detalle fallido. Distingue «no existe» de «no es tuya», que son
 * las dos únicas respuestas con una explicación propia en el contrato.
 */
export function tituloDeErrorDeLiquidacion(error: unknown): string {
  if (esLiquidacionNoEncontrada(error)) {
    return 'No encontramos la liquidación';
  }
  if (esLiquidacionAjena(error)) {
    return 'Esta liquidación es de otro conductor';
  }
  return 'No pudimos cargar la liquidación';
}
