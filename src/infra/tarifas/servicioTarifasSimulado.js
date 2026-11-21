/**
 * @deprecated Desde M7 (ADR 11), el adaptador real de tarifas es
 * `src/dominio/tarifas/servicio.js`, cableado en `src/composicion.js`. Este archivo se
 * conserva sólo como marcador histórico y no debe importarse.
 */
export function crearServicioTarifasSimulado() {
  throw new Error('El adaptador simulado de tarifas fue retirado; use el servicio de M7.');
}
