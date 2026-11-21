import { centavosADecimal, desglosePublico } from './valores.js';

/** Identifica al adaptador real de M7 en los importes que consume M6. */
export const ORIGEN_TARIFAS = 'tarifas';
export const REGLA_REPARTO_PARTES_IGUALES = 'partes_iguales';

/** Medio de pago simulado de M7: no hay pasarela real ni PAN/CVV en el sistema. */
export const TIPO_METODO_PAGO_SIMULADO = 'tarjeta_simulada';
export const ESTADO_METODO_PAGO_ACTIVO = 'activo';
export const ESTADO_METODO_PAGO_ELIMINADO = 'eliminado';
export const ESTADOS_METODO_PAGO = Object.freeze([
  ESTADO_METODO_PAGO_ACTIVO,
  ESTADO_METODO_PAGO_ELIMINADO,
]);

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

/**
 * Método de pago simulado de un pasajero (esquema `tarifas`, tabla `metodos_pago`).
 *
 * `token` guarda la **referencia tokenizada** que devuelve el tokenizador, nunca el token
 * original ni un PAN. Ni el token ni el dueño salen por `aPublico()`: la respuesta sólo
 * publica la marca, los últimos cuatro dígitos y los metadatos del método.
 *
 * El borrado es lógico (`estado = 'eliminado'`), de modo que una orden futura pueda seguir
 * referenciando el método por su identificador sin que la fila desaparezca.
 */
export class MetodoPago {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, tipo, marca, ultimos4, alias, predeterminado, estado, creadoEn, actualizadoEn,
    } = this;

    return {
      id,
      tipo,
      marca,
      ultimos4,
      alias,
      predeterminado,
      estado,
      creadoEn,
      actualizadoEn,
    };
  }
}
