import { randomUUID } from 'node:crypto';
import { ErrorDeValidacion } from '../errores.js';
import { TIPOS_VEHICULO } from '../conductores/modelos.js';

/**
 * Parámetros por omisión de M7, **en centavos**. Reproducen en centavos los importes en pesos
 * que hasta este corte publicaba la configuración histórica de `TARIFAS_*`:
 * 500 / 50 / 3000 para el cargo de cancelación y 800 / 300 / 50 para el viaje.
 *
 * La moneda y la comisión también viven acá para que el adaptador en memoria arranque con la
 * misma versión 1 que siembra la migración `018_tarifas_parametros_cotizaciones.sql`.
 */
export const PARAMETROS_TARIFA_POR_OMISION = Object.freeze({
  moneda: 'ARS',
  cargoCancelacionBaseCentavos: 50_000,
  cargoCancelacionPorKmCentavos: 5_000,
  cargoCancelacionMaximoCentavos: 300_000,
  viajeBaseCentavos: 80_000,
  viajePorKmCentavos: 30_000,
  viajePorMinutoCentavos: 5_000,
  comisionPct: 20,
});

const MONEDA_ISO = /^[A-Z]{3}$/;

function invalido(campo, mensaje) {
  throw new ErrorDeValidacion('DATO_TARIFA_INVALIDO', 'Los datos de la tarifa no son válidos.', [
    { campo, mensaje },
  ]);
}

function textoOpcional(valor, campo, maximo) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== 'string') invalido(campo, 'Debe ser un texto.');
  const limpio = valor.trim();
  if (limpio.length > maximo) invalido(campo, `Debe tener hasta ${maximo} caracteres.`);
  return limpio || null;
}

/** Importe interno (centavos enteros) a la representación pública con dos decimales. */
export function centavosADecimal(centavos) {
  if (typeof centavos !== 'number' || !Number.isFinite(centavos)) {
    invalido('importe', 'Debe ser un importe en centavos.');
  }
  return Math.round(centavos) / 100;
}

export function decimalACentavos(valor, campo) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) {
    invalido(campo, 'Debe ser un importe no negativo.');
  }
  return Math.round(valor * 100);
}

export function decimalPositivoACentavos(valor, campo) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) {
    invalido(campo, 'Debe ser un importe mayor que cero.');
  }
  return Math.round(valor * 100);
}

export function comisionValida(valor) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > 100) {
    invalido('comisionPct', 'Debe ser un porcentaje entre 0 y 100.');
  }
  return Math.round(valor * 100) / 100;
}

/**
 * Importe de un reintegro (RF-7.5): decimal positivo en unidades monetarias, convertido a
 * centavos. Un valor que redondea a cero (por ejemplo `0,001`) no es un reintegro válido.
 */
export function importeReintegroCentavos(valor) {
  const centavos = decimalPositivoACentavos(valor, 'importe');
  if (centavos < 1) invalido('importe', 'Debe ser un importe de al menos 0,01.');
  return centavos;
}

/** Motivo de un reintegro: 5 a 300 caracteres, el mismo rango que el motivo de M6. */
export function motivoReintegro(valor, campo = 'motivo') {
  if (typeof valor !== 'string') invalido(campo, 'Debe ser un texto.');
  const limpio = valor.trim();
  if (limpio.length < 5 || limpio.length > 300) {
    invalido(campo, 'Debe tener entre 5 y 300 caracteres.');
  }
  return limpio;
}

export function puntoTarifa(valor, campo) {
  if (!valor || typeof valor !== 'object') {
    invalido(campo, 'Debe indicar latitud y longitud.');
  }
  const { latitud, longitud } = valor;
  if (!Number.isFinite(latitud) || latitud < -90 || latitud > 90) {
    invalido(`${campo}.latitud`, 'La latitud debe estar entre -90 y 90.');
  }
  if (!Number.isFinite(longitud) || longitud < -180 || longitud > 180) {
    invalido(`${campo}.longitud`, 'La longitud debe estar entre -180 y 180.');
  }
  return {
    latitud,
    longitud,
    direccion: textoOpcional(valor.direccion, `${campo}.direccion`, 200),
  };
}

export function recorridoValido({ origen, destino }) {
  if (origen.latitud === destino.latitud && origen.longitud === destino.longitud) {
    invalido('destino', 'El destino debe ser distinto del origen.');
  }
  return true;
}

export function tipoVehiculoTarifa(valor) {
  if (valor === null || valor === undefined) return null;
  if (!TIPOS_VEHICULO.includes(valor)) invalido('tipoVehiculo', 'Debe ser auto o moto.');
  return valor;
}

export function plazasTarifa(valor, tipoVehiculo) {
  const plazas = valor ?? 1;
  if (!Number.isInteger(plazas) || plazas < 1 || plazas > 6) {
    invalido('plazas', 'Debe ser un entero entre 1 y 6.');
  }
  if (tipoVehiculo === 'moto' && plazas > 1) {
    invalido('plazas', 'Una moto admite una sola plaza.');
  }
  return plazas;
}

export function accesibleTarifa(valor) {
  if (valor === null || valor === undefined) return false;
  if (typeof valor !== 'boolean') invalido('accesible', 'Debe ser verdadero o falso.');
  return valor;
}

/** Cantidad de pasajeros que comparten el viaje; acota el reparto a la capacidad máxima. */
export function cantidadPasajerosTarifa(valor) {
  if (!Number.isInteger(valor) || valor < 1 || valor > 6) {
    invalido('cantidadPasajeros', 'Debe ser un entero entre 1 y 6.');
  }
  return valor;
}

/** Normaliza la estimación de ruta que devuelve `ServicioMapas` (ADR 6, M7 usa M4 directo). */
export function rutaTarifa(ruta) {
  if (!ruta || typeof ruta !== 'object') {
    invalido('ruta', 'Debe indicar distancia y duración.');
  }
  const { distanciaMetros, duracionSegundos } = ruta;
  if (typeof distanciaMetros !== 'number' || !Number.isFinite(distanciaMetros) || distanciaMetros < 0) {
    invalido('ruta.distanciaMetros', 'Debe ser un número no negativo.');
  }
  if (typeof duracionSegundos !== 'number' || !Number.isFinite(duracionSegundos) || duracionSegundos < 0) {
    invalido('ruta.duracionSegundos', 'Debe ser un número no negativo.');
  }
  return { distanciaMetros, duracionSegundos };
}

/**
 * Acepta identificadores de usuario o los objetos que ya usa M6 (`clienteUsuarioId`). No
 * accede a ningún esquema: sólo normaliza lo que recibe para repartir el importe.
 */
export function pasajerosTarifa(valor) {
  if (!Array.isArray(valor) || valor.length === 0) {
    invalido('pasajeros', 'Debe indicar al menos un pasajero.');
  }
  const ids = valor.map((pasajero) => {
    if (typeof pasajero === 'string') return pasajero.trim();
    return String(pasajero?.usuarioId ?? pasajero?.clienteUsuarioId ?? '').trim();
  });
  if (ids.some((id) => id.length === 0 || id.length > 100)) {
    invalido('pasajeros', 'Cada pasajero debe tener un identificador.');
  }
  if (new Set(ids).size !== ids.length) {
    invalido('pasajeros', 'No puede repetir pasajeros.');
  }
  return ids;
}

/**
 * Reparto en centavos: cada pasajero recibe la parte entera y el residuo queda en la última
 * posición. Así la suma de las partes es exactamente el total, sin errores flotantes.
 */
export function repartirEnCentavos(totalCentavos, cantidad) {
  if (!Number.isInteger(totalCentavos) || totalCentavos < 0) {
    invalido('importe', 'Debe ser un importe entero no negativo.');
  }
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    invalido('pasajeros', 'Debe indicar al menos un pasajero.');
  }
  const base = Math.floor(totalCentavos / cantidad);
  const residuo = totalCentavos - base * cantidad;
  return Array.from(
    { length: cantidad },
    (_, indice) => base + (indice === cantidad - 1 ? residuo : 0),
  );
}

/**
 * Comisión y neto de una captura, en centavos enteros. La comisión se redondea una sola vez
 * al centavo y el neto es la diferencia exacta, de modo que `comision + neto = importe`.
 * La alícuota sale de la versión vigente de parámetros (ADR 11, decisión 8).
 */
export function comisionYNeto(importeCentavos, comisionPct) {
  if (!Number.isInteger(importeCentavos) || importeCentavos < 0) {
    invalido('importe', 'Debe ser un importe entero no negativo.');
  }
  if (typeof comisionPct !== 'number' || !Number.isFinite(comisionPct) ||
    comisionPct < 0 || comisionPct > 100) {
    invalido('comisionPct', 'Debe ser un porcentaje entre 0 y 100.');
  }
  const comisionCentavos = Math.round((importeCentavos * comisionPct) / 100);
  return { comisionCentavos, netoCentavos: importeCentavos - comisionCentavos };
}

const FECHA_ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Tope del período que puede cubrir una liquidación (RF-7.8). Un año más un día admite tanto
 * un rango anual inclusivo como el 29 de febrero de un año bisiesto, y evita que una consulta
 * administrativa pida liquidar toda la historia de un conductor de una sola vez.
 */
export const DIAS_MAXIMOS_LIQUIDACION = 366;

function periodoInvalido(campo, mensaje) {
  throw new ErrorDeValidacion('PERIODO_INVALIDO', 'El período de la liquidación no es válido.', [
    { campo, mensaje },
  ]);
}

/**
 * Día de una liquidación en formato `AAAA-MM-DD`. Además del formato, exige una fecha real:
 * `2026-02-30` o `2026-13-01` se rechazan con `PERIODO_INVALIDO` (400) y no se convierten en
 * otro día por acarreo del calendario.
 */
export function diaLiquidacion(valor, campo = 'desde') {
  if (typeof valor !== 'string' || !FECHA_ISO_DIA.test(valor)) {
    periodoInvalido(campo, 'Debe ser una fecha en formato AAAA-MM-DD.');
  }
  const instante = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== valor) {
    periodoInvalido(campo, 'Debe ser una fecha real en formato AAAA-MM-DD.');
  }
  return valor;
}

/**
 * Período inclusivo `desde`..`hasta` en UTC. El tope es `DIAS_MAXIMOS_LIQUIDACION`; un rango
 * invertido o demasiado largo responde `PERIODO_INVALIDO` (400) antes de tocar la persistencia.
 */
export function periodoLiquidacion(desde, hasta) {
  const inicio = diaLiquidacion(desde, 'desde');
  const fin = diaLiquidacion(hasta, 'hasta');
  if (fin < inicio) periodoInvalido('hasta', 'No puede ser anterior a desde.');

  const dias =
    Math.round(
      (Date.parse(`${fin}T00:00:00.000Z`) - Date.parse(`${inicio}T00:00:00.000Z`)) / 86_400_000,
    ) + 1;
  if (dias > DIAS_MAXIMOS_LIQUIDACION) {
    periodoInvalido('hasta', `El período no puede superar ${DIAS_MAXIMOS_LIQUIDACION} días.`);
  }
  return { desde: inicio, hasta: fin };
}

/**
 * Neto liquidado de una orden, en centavos enteros. El reintegro reduce el bruto en su importe
 * nominal y el neto en la parte **proporcional** que representaba la comisión:
 *
 * ```text
 * bruto   = importeCentavos - reintegradoCentavos
 * neto    = netoCentavos - round(reintegradoCentavos * netoCentavos / importeCentavos)
 * comision = bruto - neto
 * ```
 *
 * El redondeo ocurre una sola vez y el resultado se acota a `[0, netoCentavos]`, de modo que
 * un acumulado inconsistente nunca produce una liquidación negativa ni mayor al neto original.
 * Una orden de importe cero no tiene nada que liquidar y devuelve `0`.
 */
export function netoLiquidadoCentavos({ importeCentavos, netoCentavos, reintegradoCentavos = 0 }) {
  for (const [campo, valor] of [
    ['importeCentavos', importeCentavos],
    ['netoCentavos', netoCentavos],
    ['reintegradoCentavos', reintegradoCentavos],
  ]) {
    if (!Number.isInteger(valor) || valor < 0) {
      invalido(campo, 'Debe ser un importe en centavos entero no negativo.');
    }
  }
  if (importeCentavos === 0) return 0;

  const reduccion = Math.round((reintegradoCentavos * netoCentavos) / importeCentavos);
  return Math.min(netoCentavos, Math.max(0, netoCentavos - reduccion));
}

/** Valida y convierte los parámetros que acepta un reemplazo administrativo. */
export function parametrosDesdeDatos(datos) {
  if (!datos || typeof datos !== 'object') {
    invalido('parametros', 'Debe indicar los parámetros tarifarios.');
  }
  const {
    moneda,
    viaje,
    cargoCancelacion,
    comisionPct = PARAMETROS_TARIFA_POR_OMISION.comisionPct,
  } = datos;

  if (typeof moneda !== 'string') invalido('moneda', 'Debe ser un código ISO de tres letras.');
  const codigo = moneda.trim().toUpperCase();
  if (!MONEDA_ISO.test(codigo)) invalido('moneda', 'Debe ser un código ISO de tres letras.');
  if (!viaje || typeof viaje !== 'object') {
    invalido('viaje', 'Debe indicar base, porKm y porMinuto.');
  }
  if (!cargoCancelacion || typeof cargoCancelacion !== 'object') {
    invalido('cargoCancelacion', 'Debe indicar base, porKm y maximo.');
  }

  return {
    moneda: codigo,
    viajeBaseCentavos: decimalACentavos(viaje.base, 'viaje.base'),
    viajePorKmCentavos: decimalACentavos(viaje.porKm, 'viaje.porKm'),
    viajePorMinutoCentavos: decimalACentavos(viaje.porMinuto, 'viaje.porMinuto'),
    cargoCancelacionBaseCentavos: decimalACentavos(
      cargoCancelacion.base,
      'cargoCancelacion.base',
    ),
    cargoCancelacionPorKmCentavos: decimalACentavos(
      cargoCancelacion.porKm,
      'cargoCancelacion.porKm',
    ),
    cargoCancelacionMaximoCentavos: decimalPositivoACentavos(
      cargoCancelacion.maximo,
      'cargoCancelacion.maximo',
    ),
    comisionPct: comisionValida(comisionPct),
  };
}

/**
 * Versión inicial de parámetros para el adaptador en memoria. Sin argumentos produce la
 * misma versión 1 que la migración siembra en PostgreSQL.
 */
export function crearParametrosIniciales({
  id = randomUUID(),
  version = 1,
  ahora = new Date(),
  creadoPor = null,
  ...valores
} = {}) {
  const instante = new Date(ahora);
  return {
    id,
    version,
    vigenteDesde: instante,
    vigenteHasta: null,
    ...PARAMETROS_TARIFA_POR_OMISION,
    ...valores,
    creadoEn: instante,
    creadoPor,
  };
}

const CLAVES_CENTAVOS = Object.freeze({
  baseCentavos: 'base',
  porKmCentavos: 'porKm',
  porMinutoCentavos: 'porMinuto',
  porDistanciaCentavos: 'porDistancia',
  porTiempoCentavos: 'porTiempo',
  subtotalCentavos: 'subtotal',
  minimoCentavos: 'minimo',
  totalCentavos: 'total',
});

/**
 * Convierte un desglose interno en centavos a la forma pública con importes decimales. Las
 * claves que no son importes (`kilometros`, `minutos`, `versionParametros`) pasan intactas.
 */
export function desglosePublico(desglose = {}) {
  const publico = {};
  for (const [clave, valor] of Object.entries(desglose)) {
    if (Object.hasOwn(CLAVES_CENTAVOS, clave)) {
      publico[CLAVES_CENTAVOS[clave]] = centavosADecimal(valor);
    } else {
      publico[clave] = valor;
    }
  }
  return publico;
}

/** La vigencia de una cotización es configuración de composición, no del dominio. */
export function ttlValido(valor) {
  if (!Number.isInteger(valor) || valor <= 0) {
    throw new TypeError('cotizacionTtlMs debe ser un entero positivo.');
  }
  return valor;
}

/** Tope de métodos de pago activos por pasajero (RF-7.2). */
export const MAXIMO_METODOS_PAGO = 10;

function metodoPagoInvalido(campo, mensaje) {
  throw new ErrorDeValidacion(
    'METODO_PAGO_INVALIDO',
    'Los datos del método de pago no son válidos.',
    [{ campo, mensaje }],
  );
}

/**
 * Alias visible de un método de pago. En el alta es opcional y se guarda `null`; en una
 * actualización, si el campo está presente, debe ser un texto no vacío de hasta 50 caracteres.
 */
export function aliasMetodoPago(valor, { opcional = false } = {}) {
  if (valor === undefined || valor === null) {
    if (opcional) return null;
    metodoPagoInvalido('alias', 'Debe ser un texto de entre 1 y 50 caracteres.');
  }
  if (typeof valor !== 'string') metodoPagoInvalido('alias', 'Debe ser un texto.');
  const limpio = valor.trim();
  if (limpio.length === 0 || limpio.length > 50) {
    metodoPagoInvalido('alias', 'Debe tener entre 1 y 50 caracteres.');
  }
  return limpio;
}

export function predeterminadoMetodoPago(valor) {
  if (typeof valor !== 'boolean') {
    metodoPagoInvalido('predeterminado', 'Debe ser verdadero o falso.');
  }
  return valor;
}

/**
 * Valida el resultado del tokenizador. Lo único que se persiste es la `referencia`
 * tokenizada: el token original no llega al repositorio ni a los logs.
 */
export function datosTokenizado(resultado) {
  const marca = typeof resultado?.marca === 'string' ? resultado.marca.trim() : '';
  const ultimos4 = typeof resultado?.ultimos4 === 'string' ? resultado.ultimos4.trim() : '';
  const referencia =
    typeof resultado?.referencia === 'string' ? resultado.referencia.trim() : '';

  if (!marca || marca.length > 40 || !/^[0-9]{4}$/.test(ultimos4) || !referencia) {
    throw new ErrorDeValidacion('METODO_PAGO_INVALIDO', 'El token de pago no es válido.');
  }
  return { marca, ultimos4, referencia };
}
