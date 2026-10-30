import { ErrorDeValidacion } from '../errores.js';

export const TIPOS_VEHICULO = Object.freeze(['auto', 'moto', 'cualquiera']);
export const CANALES_COMUNICACION = Object.freeze(['email', 'push', 'sms']);
export const TIPOS_DIRECCION = Object.freeze(['origen', 'destino', 'ambos']);
export const MAXIMO_DIRECCIONES = 20;

const REGEX_TELEFONO = /^[+0-9 ()-]+$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function error(codigo, mensaje, campo, detalle) {
  return new ErrorDeValidacion(codigo, mensaje, [{ campo, mensaje: detalle }]);
}

export function normalizarTelefono(telefono) {
  if (telefono === undefined || telefono === null) {
    return null;
  }

  if (typeof telefono !== 'string') {
    throw error('TELEFONO_INVALIDO', 'El teléfono no es válido.', 'telefono', 'Debe ser un texto.');
  }

  const limpio = telefono.trim();
  if (limpio === '') {
    return null;
  }

  const digitos = (limpio.match(/\d/g) ?? []).length;
  if (
    limpio.length < 6 ||
    limpio.length > 20 ||
    !REGEX_TELEFONO.test(limpio) ||
    digitos < 6
  ) {
    throw error(
      'TELEFONO_INVALIDO',
      'El teléfono no es válido.',
      'telefono',
      'Use entre 6 y 20 caracteres con al menos 6 dígitos.',
    );
  }

  return limpio;
}

export function validarFechaNacimiento(fecha, ahora = new Date()) {
  if (fecha === undefined || fecha === null) {
    return null;
  }

  if (typeof fecha !== 'string') {
    throw error(
      'FECHA_NACIMIENTO_INVALIDA',
      'La fecha de nacimiento no es válida.',
      'fechaNacimiento',
      'Use el formato YYYY-MM-DD.',
    );
  }

  const limpia = fecha.trim();
  if (limpia === '') {
    return null;
  }

  const fechaObjeto = new Date(`${limpia}T00:00:00.000Z`);
  if (
    !REGEX_FECHA.test(limpia) ||
    Number.isNaN(fechaObjeto.getTime()) ||
    fechaObjeto.toISOString().slice(0, 10) !== limpia
  ) {
    throw error(
      'FECHA_NACIMIENTO_INVALIDA',
      'La fecha de nacimiento no es válida.',
      'fechaNacimiento',
      'Use el formato YYYY-MM-DD.',
    );
  }

  if (fechaObjeto.getTime() > ahora.getTime()) {
    throw error(
      'FECHA_NACIMIENTO_INVALIDA',
      'La fecha de nacimiento no es válida.',
      'fechaNacimiento',
      'No puede ser una fecha futura.',
    );
  }

  return limpia;
}

export function validarEtiqueta(etiqueta) {
  if (typeof etiqueta !== 'string') {
    throw error('ETIQUETA_INVALIDA', 'La etiqueta no es válida.', 'etiqueta', 'Debe ser un texto.');
  }

  const limpia = etiqueta.trim();
  if (limpia.length < 1 || limpia.length > 50) {
    throw error(
      'ETIQUETA_INVALIDA',
      'La etiqueta no es válida.',
      'etiqueta',
      'Debe tener entre 1 y 50 caracteres.',
    );
  }

  return limpia;
}

export function validarDireccion(direccion) {
  if (typeof direccion !== 'string') {
    throw error(
      'DIRECCION_INVALIDA',
      'La dirección no es válida.',
      'direccion',
      'Debe ser un texto.',
    );
  }

  const limpia = direccion.trim();
  if (limpia.length < 1 || limpia.length > 200) {
    throw error(
      'DIRECCION_INVALIDA',
      'La dirección no es válida.',
      'direccion',
      'Debe tener entre 1 y 200 caracteres.',
    );
  }

  return limpia;
}

export function validarTipoDireccion(tipo) {
  const valor = tipo ?? 'ambos';
  if (!TIPOS_DIRECCION.includes(valor)) {
    throw error(
      'TIPO_DIRECCION_INVALIDO',
      'El tipo de dirección no es válido.',
      'tipo',
      `Valores permitidos: ${TIPOS_DIRECCION.join(', ')}.`,
    );
  }
  return valor;
}

export function validarCoordenadas(latitud, longitud) {
  const tieneLatitud = latitud !== undefined && latitud !== null;
  const tieneLongitud = longitud !== undefined && longitud !== null;

  if (!tieneLatitud && !tieneLongitud) {
    return { latitud: null, longitud: null };
  }

  if (tieneLatitud !== tieneLongitud) {
    throw error(
      'COORDENADAS_INVALIDAS',
      'Las coordenadas no son válidas.',
      tieneLatitud ? 'longitud' : 'latitud',
      'Debe enviar latitud y longitud juntas.',
    );
  }

  const lat = Number(latitud);
  const lon = Number(longitud);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw error(
      'COORDENADAS_INVALIDAS',
      'Las coordenadas no son válidas.',
      'latitud',
      'Latitud entre -90 y 90; longitud entre -180 y 180.',
    );
  }

  return { latitud: lat, longitud: lon };
}

export function validarFavorita(favorita) {
  if (favorita === undefined || favorita === null) {
    return false;
  }

  if (typeof favorita !== 'boolean') {
    throw error(
      'FAVORITA_INVALIDA',
      'El valor de favorita no es válido.',
      'favorita',
      'Debe ser verdadero o falso.',
    );
  }

  return favorita;
}

export function validarTipoVehiculo(tipoVehiculo) {
  const valor = tipoVehiculo ?? 'cualquiera';
  if (!TIPOS_VEHICULO.includes(valor)) {
    throw error(
      'TIPO_VEHICULO_INVALIDO',
      'El tipo de vehículo no es válido.',
      'tipoVehiculo',
      `Valores permitidos: ${TIPOS_VEHICULO.join(', ')}.`,
    );
  }
  return valor;
}

export function validarCanalComunicacion(canalComunicacion) {
  const valor = canalComunicacion ?? 'email';
  if (!CANALES_COMUNICACION.includes(valor)) {
    throw error(
      'CANAL_COMUNICACION_INVALIDO',
      'El canal de comunicación no es válido.',
      'canalComunicacion',
      `Valores permitidos: ${CANALES_COMUNICACION.join(', ')}.`,
    );
  }
  return valor;
}

export function validarRequiereAccesibilidad(requiereAccesibilidad) {
  if (requiereAccesibilidad === undefined || requiereAccesibilidad === null) {
    return false;
  }

  if (typeof requiereAccesibilidad !== 'boolean') {
    throw error(
      'ACCESIBILIDAD_INVALIDA',
      'La preferencia de accesibilidad no es válida.',
      'requiereAccesibilidad',
      'Debe ser verdadero o falso.',
    );
  }

  return requiereAccesibilidad;
}

export function validarDetalleAccesibilidad(detalleAccesibilidad) {
  if (detalleAccesibilidad === undefined || detalleAccesibilidad === null) {
    return null;
  }

  if (typeof detalleAccesibilidad !== 'string') {
    throw error(
      'ACCESIBILIDAD_INVALIDA',
      'El detalle de accesibilidad no es válido.',
      'detalleAccesibilidad',
      'Debe ser un texto.',
    );
  }

  const limpio = detalleAccesibilidad.trim();
  if (limpio === '') {
    return null;
  }

  if (limpio.length > 200) {
    throw error(
      'ACCESIBILIDAD_INVALIDA',
      'El detalle de accesibilidad no es válido.',
      'detalleAccesibilidad',
      'No puede superar los 200 caracteres.',
    );
  }

  return limpio;
}

export function validarPuntaje(puntaje) {
  const valor = Number(puntaje);
  if (!Number.isInteger(valor) || valor < 1 || valor > 5) {
    throw error(
      'PUNTAJE_INVALIDO',
      'El puntaje no es válido.',
      'puntaje',
      'Debe ser un entero entre 1 y 5.',
    );
  }
  return valor;
}

export function validarComentario(comentario) {
  if (comentario === undefined || comentario === null) {
    return null;
  }

  if (typeof comentario !== 'string') {
    throw error(
      'COMENTARIO_INVALIDO',
      'El comentario no es válido.',
      'comentario',
      'Debe ser un texto.',
    );
  }

  const limpio = comentario.trim();
  if (limpio === '') {
    return null;
  }

  if (limpio.length > 500) {
    throw error(
      'COMENTARIO_INVALIDO',
      'El comentario no es válido.',
      'comentario',
      'No puede superar los 500 caracteres.',
    );
  }

  return limpio;
}
