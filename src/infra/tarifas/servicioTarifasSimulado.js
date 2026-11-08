/**
 * Adaptador provisional del puerto `ServicioTarifas` (RF-7.x pertenece a M7, que todavía no
 * existe). Es determinista y configurable, y sigue el mismo patrón que
 * `servicioMapasHaversine`: una implementación honesta detrás de un puerto, reemplazable en
 * `composicion.js` cuando llegue M7 (ADR 8, decisión 3).
 *
 * El campo `origen` de la respuesta identifica al adaptador, de modo que cualquier importe
 * que aparezca en la API se pueda reconocer como simulado sin leer el código.
 */
export function crearServicioTarifasSimulado({
  cargoCancelacionBase = 500,
  cargoCancelacionPorKm = 50,
  cargoCancelacionMaximo = 3_000,
  moneda = 'ARS',
} = {}) {
  return {
    async calcularCargoCancelacion({ viaje, motivo }) {
      const kilometros = (viaje.estimacion?.distanciaMetros ?? 0) / 1_000;
      const bruto = cargoCancelacionBase + kilometros * cargoCancelacionPorKm;
      const importe = Math.round(Math.min(bruto, cargoCancelacionMaximo) * 100) / 100;

      return {
        importe,
        moneda,
        origen: 'tarifas-simulado',
        detalle: {
          base: cargoCancelacionBase,
          porKm: cargoCancelacionPorKm,
          kilometrosEstimados: Math.round(kilometros * 100) / 100,
          tope: cargoCancelacionMaximo,
          motivo,
        },
      };
    },
  };
}
