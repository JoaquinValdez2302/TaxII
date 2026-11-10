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
  viajeBase = 800,
  viajePorKm = 300,
  viajePorMinuto = 50,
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

    /**
     * Estimación provisional de la variante C (ADR 9, decisión 4). El importe se reparte en
     * partes iguales entre los pasajeros que viajarán. M7 reemplazará sólo este adaptador.
     */
    async estimarViajeCompartido({ ruta, cantidadPasajeros }) {
      const pasajeros = Math.max(1, Number(cantidadPasajeros) || 1);
      const kilometros = (Number(ruta?.distanciaMetros) || 0) / 1_000;
      const minutos = (Number(ruta?.duracionSegundos) || 0) / 60;
      const total = viajeBase + kilometros * viajePorKm + minutos * viajePorMinuto;
      const importe = Math.round((total / pasajeros) * 100) / 100;

      return {
        importe,
        moneda,
        origen: 'tarifas-simulado',
        reglaReparto: 'partes_iguales',
        detalle: {
          totalEstimado: Math.round(total * 100) / 100,
          cantidadPasajeros: pasajeros,
          base: viajeBase,
          porKm: viajePorKm,
          porMinuto: viajePorMinuto,
          kilometrosEstimados: Math.round(kilometros * 100) / 100,
          minutosEstimados: Math.round(minutos * 100) / 100,
        },
      };
    },
  };
}
