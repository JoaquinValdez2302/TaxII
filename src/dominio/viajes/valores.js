import { createHash, randomBytes, randomInt } from 'node:crypto';
import { ErrorDeValidacion } from '../errores.js';

const LONGITUD_CODIGO = 6;

function invalido(campo, mensaje) {
  throw new ErrorDeValidacion('DATO_VIAJE_INVALIDO', 'Los datos del viaje no son válidos.', [
    { campo, mensaje },
  ]);
}

export function texto(valor, campo, maximo, { obligatorio = false } = {}) {
  if ((valor === null || valor === undefined) && !obligatorio) return null;
  if (typeof valor !== 'string') invalido(campo, 'Debe ser un texto.');
  const limpio = valor.trim();
  if ((!limpio && obligatorio) || limpio.length > maximo) {
    invalido(campo, `Debe tener entre ${obligatorio ? 1 : 0} y ${maximo} caracteres.`);
  }
  return limpio || null;
}

export function motivo(valor, campo = 'motivo') {
  const limpio = texto(valor, campo, 300, { obligatorio: true });
  if (limpio.length < 5) invalido(campo, 'Debe tener al menos 5 caracteres.');
  return limpio;
}

export function distanciaRecorrida(valor) {
  if (!Number.isFinite(valor) || valor < 0 || valor > 1_000_000) {
    invalido('distanciaMetros', 'Debe ser un número entre 0 y 1000000.');
  }
  return valor;
}

export function duracionRecorrida(valor) {
  if (!Number.isFinite(valor) || valor < 0 || valor > 86_400) {
    invalido('duracionSegundos', 'Debe ser un número entre 0 y 86400.');
  }
  return valor;
}

/**
 * El código de inicio es aleatorio: no deriva del viaje, del cliente ni de la fecha, de modo
 * que conocer uno no permite predecir otro (ADR 8, decisión 2).
 */
export function generarCodigoVerificacion() {
  let codigo = '';
  for (let digito = 0; digito < LONGITUD_CODIGO; digito += 1) {
    codigo += String(randomInt(0, 10));
  }
  return codigo;
}

/** Se almacena el hash, nunca el código en claro. */
export function hashearCodigo(codigo) {
  return createHash('sha256').update(String(codigo)).digest('hex');
}

export function codigoVerificacionValido(valor) {
  if (typeof valor !== 'string' || !/^\d{6}$/.test(valor.trim())) {
    invalido('codigoVerificacion', 'Debe ser un código numérico de 6 dígitos.');
  }
  return valor.trim();
}

/**
 * Token QR opaco para iniciar el viaje (RF-8.3, ADR 13, decisión 2). 256 bits en base64url
 * (43 caracteres, sin relleno): entropía alta y sin derivar del viaje, del cliente ni de la
 * fecha, de modo que conocer uno no permite predecir otro. No es el código de 6 dígitos, cuya
 * entropía (10^6) lo haría adivinable en bruto.
 */
export function generarTokenQr() {
  return randomBytes(32).toString('base64url');
}

/** Se almacena el hash del token, nunca el token en claro. */
export function hashearTokenQr(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function qrTokenValido(valor) {
  if (typeof valor !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(valor.trim())) {
    invalido('qrToken', 'Debe ser un token QR válido.');
  }
  return valor.trim();
}

/**
 * Política de cargo de cancelación de M6 (RF-6.6, ADR 8, decisión 3). Decide si corresponde;
 * el importe lo calcula el puerto de tarifas.
 */
export function evaluarCargoCancelacion({ viaje, origenCancelacion, ahora, graciaMs }) {
  if (origenCancelacion !== 'cliente') {
    return { aplica: false, motivo: 'La cancelación no fue solicitada por el cliente.' };
  }
  if (viaje.estado === 'arribado') {
    return { aplica: true, motivo: 'El conductor ya había arribado al punto de retiro.' };
  }
  // Una gracia de cero significa "sin ventana de gracia", no "una ventana de un instante":
  // sin este caso, una cancelación ocurrida en el mismo milisegundo que la creación quedaría
  // sin cargo, lo que hace indeterminable el resultado en una configuración de gracia nula.
  if (graciaMs <= 0) {
    return { aplica: true, motivo: 'No hay ventana de gracia configurada.' };
  }

  const transcurrido = ahora.getTime() - new Date(viaje.creadoEn).getTime();
  if (transcurrido > graciaMs) {
    return {
      aplica: true,
      motivo: `La cancelación ocurrió fuera de la ventana de gracia de ${graciaMs} ms.`,
    };
  }
  return { aplica: false, motivo: 'La cancelación ocurrió dentro de la ventana de gracia.' };
}

export function puntoCompartido(valor, campo) {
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
    direccion: texto(valor.direccion, `${campo}.direccion`, 200),
  };
}

export function recorridoCompartidoValido({ origen, destino }) {
  if (origen.latitud === destino.latitud && origen.longitud === destino.longitud) {
    invalido('destino', 'El destino debe ser distinto del origen.');
  }
  return true;
}
