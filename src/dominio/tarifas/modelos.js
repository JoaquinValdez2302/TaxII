import { centavosADecimal, desglosePublico } from './valores.js';

/** Identifica al adaptador real de M7 en los importes que consume M6. */
export const ORIGEN_TARIFAS = 'tarifas';
export const REGLA_REPARTO_PARTES_IGUALES = 'partes_iguales';

/**
 * Versión de parámetros tarifarios (esquema `tarifas`, tabla `parametros`). Los importes se
 * guardan en centavos enteros; `aPublico()` los expone con dos decimales, igual que la API de
 * M6, para no romper `cargoCancelacion` ni el `precio` del acompañante.
 *
 * Una versión es inmutable: reemplazarla cierra la fila vigente (`vigenteHasta`) y crea otra
 * con `version + 1`. Sólo puede haber una versión activa (índice único parcial).
 */
export class ParametrosTarifa {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, version, vigenteDesde, vigenteHasta, moneda, comisionPct, creadoEn, creadoPor,
      cargoCancelacionBaseCentavos, cargoCancelacionPorKmCentavos,
      cargoCancelacionMaximoCentavos, viajeBaseCentavos, viajePorKmCentavos,
      viajePorMinutoCentavos,
    } = this;

    return {
      id,
      version,
      vigenteDesde,
      vigenteHasta,
      moneda,
      comisionPct,
      cargoCancelacion: {
        base: centavosADecimal(cargoCancelacionBaseCentavos),
        porKm: centavosADecimal(cargoCancelacionPorKmCentavos),
        maximo: centavosADecimal(cargoCancelacionMaximoCentavos),
      },
      viaje: {
        base: centavosADecimal(viajeBaseCentavos),
        // La tarifa base es además el mínimo: un recorrido nunca cuesta menos que ella.
        minimo: centavosADecimal(viajeBaseCentavos),
        porKm: centavosADecimal(viajePorKmCentavos),
        porMinuto: centavosADecimal(viajePorMinutoCentavos),
      },
      creadoEn,
      creadoPor,
    };
  }
}

/**
 * Cotización de un viaje (esquema `tarifas`, tabla `cotizaciones`). Es una estimación
 * persistida con vencimiento, no una reserva ni un cobro: no mueve dinero y no crea una
 * orden de pago. `totalCentavos` y el desglose interno se guardan en centavos; `aPublico()`
 * devuelve `importe` con dos decimales.
 */
export class Cotizacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, origen, destino, tipoVehiculo, plazas, accesible, distanciaMetros,
      duracionSegundos, totalCentavos, moneda, desglose, reglaReparto,
      versionParametros, expiraEn, creadoEn,
    } = this;

    return {
      id,
      origen,
      destino,
      tipoVehiculo,
      plazas,
      accesible,
      distanciaMetros,
      duracionSegundos,
      importe: centavosADecimal(totalCentavos),
      moneda,
      desglose: desglosePublico(desglose),
      reglaReparto,
      versionParametros,
      expiraEn,
      creadoEn,
    };
  }
}
