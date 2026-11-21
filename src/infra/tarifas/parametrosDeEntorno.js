import { PARAMETROS_TARIFA_POR_OMISION } from '../../dominio/tarifas/valores.js';

/**
 * Traduce las variables `TARIFAS_*` (importes en pesos, con decimales) a los centavos que
 * guarda M7. Es el valor por omisión del adaptador en memoria; en PostgreSQL la fuente de
 * verdad es `tarifas.parametros`, sembrada por la migración 018 con los mismos importes.
 */
export function parametrosTarifaDesdeEntorno(entorno) {
  return {
    moneda: entorno.TARIFAS_MONEDA,
    cargoCancelacionBaseCentavos: Math.round(entorno.TARIFAS_CARGO_CANCELACION_BASE * 100),
    cargoCancelacionPorKmCentavos: Math.round(entorno.TARIFAS_CARGO_CANCELACION_POR_KM * 100),
    cargoCancelacionMaximoCentavos: Math.round(entorno.TARIFAS_CARGO_CANCELACION_MAXIMO * 100),
    viajeBaseCentavos: Math.round(entorno.TARIFAS_VIAJE_BASE * 100),
    viajePorKmCentavos: Math.round(entorno.TARIFAS_VIAJE_POR_KM * 100),
    viajePorMinutoCentavos: Math.round(entorno.TARIFAS_VIAJE_POR_MINUTO * 100),
    // No hay variable de entorno para la comisión; se conserva el 20 % de la semilla para
    // que memoria y PostgreSQL arranquen con la misma versión.
    comisionPct: PARAMETROS_TARIFA_POR_OMISION.comisionPct,
  };
}
