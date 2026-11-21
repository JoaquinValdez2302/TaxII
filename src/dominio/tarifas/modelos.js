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
 * Órdenes de cobro (esquema `tarifas`, tabla `ordenes`). `viaje` cobra la tarifa final y
 * `cancelacion` el cargo de cancelación (RF-7.4); `reserva` queda preparado para M9. Una orden
 * por pagador, viaje y tipo, garantizado por índice único parcial, y dinero siempre en centavos
 * enteros (ADR 11, adendas de pagos y reintegros).
 *
 * Una orden de cancelación no tiene conductor: se cobra al cliente que canceló y no genera
 * liquidación, porque no hay servicio prestado que repartir.
 */
export const TIPO_ORDEN_VIAJE = 'viaje';
export const TIPO_ORDEN_CANCELACION = 'cancelacion';
export const TIPOS_ORDEN = Object.freeze([TIPO_ORDEN_VIAJE, TIPO_ORDEN_CANCELACION]);

export const ESTADO_ORDEN_PENDIENTE = 'pendiente';
export const ESTADO_ORDEN_AUTORIZADA = 'autorizada';
export const ESTADO_ORDEN_CAPTURADA = 'capturada';
export const ESTADO_ORDEN_REINTEGRADA_PARCIAL = 'reintegrada_parcial';
export const ESTADO_ORDEN_REINTEGRADA_TOTAL = 'reintegrada_total';
export const ESTADO_ORDEN_CANCELADA = 'cancelada';
export const ESTADOS_ORDEN = Object.freeze([
  ESTADO_ORDEN_PENDIENTE,
  ESTADO_ORDEN_AUTORIZADA,
  ESTADO_ORDEN_CAPTURADA,
  ESTADO_ORDEN_REINTEGRADA_PARCIAL,
  ESTADO_ORDEN_REINTEGRADA_TOTAL,
  ESTADO_ORDEN_CANCELADA,
]);
/** Estados en los que todavía se puede intentar un cobro; el resto se lee sin reintentar. */
export const ESTADOS_ORDEN_PAGABLES = Object.freeze([ESTADO_ORDEN_PENDIENTE]);

/**
 * Estados desde los que se admite un reintegro (RF-7.5): una orden capturada todavía no
 * devolvió nada y una parcialmente reintegrada conserva saldo. Una orden pendiente, autorizada,
 * cancelada o ya reintegrada por completo no es reintegrable.
 */
export const ESTADOS_ORDEN_REINTEGRABLES = Object.freeze([
  ESTADO_ORDEN_CAPTURADA,
  ESTADO_ORDEN_REINTEGRADA_PARCIAL,
]);

/**
 * Estados que aportan plata a una liquidación al conductor (RF-7.8): lo capturado y lo que
 * conserva un saldo parcial. Una orden pendiente o autorizada no cobró nada, una reintegrada
 * por completo no deja bruto y una `cancelacion` no se liquida porque no tiene conductor.
 */
export const ESTADOS_ORDEN_LIQUIDABLES = Object.freeze([
  ESTADO_ORDEN_CAPTURADA,
  ESTADO_ORDEN_REINTEGRADA_PARCIAL,
]);

/**
 * Un rechazo NO es terminal: la orden sigue `pendiente` con `motivoEstado = PAGO_RECHAZADO`
 * y puede reintentarse con otro método. Estos motivos explican el último intento fallido.
 */
export const MOTIVO_SIN_METODO_PAGO = 'SIN_METODO_PAGO';
export const MOTIVO_PAGO_RECHAZADO = 'PAGO_RECHAZADO';
export const MOTIVO_CAPTURA_NO_DISPONIBLE = 'CAPTURA_NO_DISPONIBLE';

/** Operaciones del historial financiero (RF-7.7); son inmutables y se agregan una sola vez. */
export const TIPO_OPERACION_AUTORIZACION = 'autorizacion';
export const TIPO_OPERACION_CAPTURA = 'captura';
export const TIPO_OPERACION_RECHAZO = 'rechazo';
export const TIPO_OPERACION_REINTEGRO = 'reintegro';
export const TIPOS_OPERACION = Object.freeze([
  TIPO_OPERACION_AUTORIZACION,
  TIPO_OPERACION_CAPTURA,
  TIPO_OPERACION_RECHAZO,
  TIPO_OPERACION_REINTEGRO,
]);

/**
 * Liquidación al conductor (RF-7.8, esquema `tarifas`, tablas `liquidaciones` y
 * `liquidacion_ordenes`). Agrupa las órdenes de viaje de un conductor en una ventana de días
 * UTC inclusiva y calcula el bruto, la comisión y el neto a pagarle.
 *
 * El pago es **simulado**: no hay transferencia real, no se llama a ninguna pasarela y no se
 * guarda una cuenta bancaria. `liquidarLiquidacion` sólo cambia el estado y escribe una
 * referencia `sim-liq-<id>`.
 */
export const ESTADO_LIQUIDACION_PENDIENTE = 'pendiente';
export const ESTADO_LIQUIDACION_LIQUIDADA = 'liquidada';
export const ESTADOS_LIQUIDACION = Object.freeze([
  ESTADO_LIQUIDACION_PENDIENTE,
  ESTADO_LIQUIDACION_LIQUIDADA,
]);

export const ESTADO_OPERACION_APROBADA = 'aprobada';
export const ESTADO_OPERACION_RECHAZADA = 'rechazada';
export const ESTADO_OPERACION_CAPTURADA = 'capturada';
export const ESTADO_OPERACION_REINTEGRADA = 'reintegrada';
export const ESTADOS_OPERACION = Object.freeze([
  ESTADO_OPERACION_APROBADA,
  ESTADO_OPERACION_RECHAZADA,
  ESTADO_OPERACION_CAPTURADA,
  ESTADO_OPERACION_REINTEGRADA,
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

/**
 * Orden de cobro de un pagador (tabla `tarifas.ordenes`). Guarda el importe en centavos y
 * expone `importe`, `comision`, `neto` y `reintegrado` con dos decimales.
 *
 * `tipo` distingue el cargo de la tarifa final (`viaje`) del cargo de cancelación
 * (`cancelacion`). `reintegradoCentavos` acumula los reintegros totales o parciales de RF-7.5;
 * una orden `capturada` o `reintegrada_parcial` conserva saldo reintegrable
 * (`importeCentavos - reintegradoCentavos`).
 *
 * `detalle` es auditoría interna (versión de parámetros, desglose y regla de reparto) y no
 * sale por `aPublico()`: la respuesta pública no repite precios internos ni datos de la
 * pasarela. Tampoco expone tokens ni el dueño del método de pago.
 */
export class OrdenCobro {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, viajeId, reservaId, usuarioId, conductorUsuarioId, tipo, estado, importeCentavos,
      moneda, comisionCentavos, netoCentavos, metodoPagoId, reglaReparto, motivoEstado,
      capturadoEn, reintegradoCentavos, creadoEn, actualizadoEn,
    } = this;

    return {
      id,
      viajeId,
      reservaId,
      usuarioId,
      conductorUsuarioId,
      tipo,
      estado,
      importe: centavosADecimal(importeCentavos),
      moneda,
      comision:
        comisionCentavos === null || comisionCentavos === undefined
          ? null
          : centavosADecimal(comisionCentavos),
      neto:
        netoCentavos === null || netoCentavos === undefined
          ? null
          : centavosADecimal(netoCentavos),
      metodoPagoId,
      reglaReparto,
      motivoEstado,
      capturadoEn,
      reintegrado: centavosADecimal(reintegradoCentavos ?? 0),
      creadoEn,
      actualizadoEn,
    };
  }
}

/**
 * Liquidación al conductor (RF-7.8, tabla `tarifas.liquidaciones`). Cubre un conductor y un
 * rango de días **inclusivo** `desde`..`hasta` en UTC sobre `ordenes.capturado_en`.
 *
 * `totalBrutoCentavos` es lo efectivamente capturado menos lo reintegrado;
 * `comisionCentavos` es la comisión retenida y `totalNetoCentavos` lo que recibe el conductor.
 * La suma de las líneas coincide exactamente con los totales, sin redondeos acumulados.
 *
 * `aPublico()` expone importes decimales y las fechas tal como se guardaron (`AAAA-MM-DD`),
 * pero nunca el detalle interno ni datos de la pasarela.
 */
export class Liquidacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, conductorUsuarioId, desde, hasta, estado, moneda, totalBrutoCentavos,
      comisionCentavos, totalNetoCentavos, cantidadOrdenes, referencia, creadoPor,
      creadoEn, actualizadoEn, liquidadaEn, liquidadaPor,
    } = this;

    return {
      id,
      conductorUsuarioId,
      desde,
      hasta,
      estado,
      moneda,
      totalBruto: centavosADecimal(totalBrutoCentavos),
      comision: centavosADecimal(comisionCentavos),
      totalNeto: centavosADecimal(totalNetoCentavos),
      cantidadOrdenes,
      referencia,
      creadoPor,
      creadoEn,
      actualizadoEn,
      liquidadaEn,
      liquidadaPor,
    };
  }
}

/**
 * Línea de una liquidación (tabla `tarifas.liquidacion_ordenes`): el aporte de **una** orden de
 * cobro a la liquidación. `importeCentavos` es el bruto liquidado de esa orden
 * (`importeCentavos - reintegradoCentavos`) y `comisionCentavos + netoCentavos` suman
 * exactamente ese bruto.
 *
 * `reintegradoCentavos` es un dato **interno** que el adaptador PostgreSQL usa para verificar
 * que la orden no cambió entre el cálculo y la escritura (`LIQUIDACION_DESACTUALIZADA`); no
 * sale por `aPublico()`.
 */
export class LineaLiquidacion {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, liquidacionId, ordenId, viajeId, importeCentavos, moneda, comisionCentavos,
      netoCentavos, capturadoEn,
    } = this;

    return {
      id,
      liquidacionId,
      ordenId,
      viajeId,
      importe: centavosADecimal(importeCentavos),
      moneda,
      comision: centavosADecimal(comisionCentavos),
      neto: centavosADecimal(netoCentavos),
      capturadoEn,
    };
  }
}

/**
 * Evento inmutable del historial financiero (tabla `tarifas.operaciones`). `datos` guarda
 * metadatos internos (por ejemplo el motivo de un rechazo o de un reintegro) y no se publica;
 * `referencia` es el identificador idempotente que devuelve la pasarela, o `sim-ref-<uuid>`
 * para un reintegro, nunca un token ni un PAN.
 */
export class OperacionPago {
  constructor(datos) {
    Object.assign(this, datos);
  }

  aPublico() {
    const {
      id, ordenId, tipo, estado, importeCentavos, moneda, referencia, ocurridoEn,
    } = this;

    return {
      id,
      ordenId,
      tipo,
      estado,
      importe: centavosADecimal(importeCentavos),
      moneda,
      referencia,
      ocurridoEn,
    };
  }
}
