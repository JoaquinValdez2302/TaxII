import { ErrorDeValidacion } from '../errores.js';
import { TIPOS_VEHICULO } from './modelos.js';

function invalido(campo, mensaje) {
  throw new ErrorDeValidacion('DATO_CONDUCTOR_INVALIDO', 'Los datos no son válidos.', [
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

export function telefonoConductor(valor) {
  const limpio = texto(valor, 'telefono', 25);
  if (limpio === null) return null;
  const digitos = (limpio.match(/\d/g) ?? []).length;
  if (!/^[+0-9 ()-]+$/.test(limpio) || digitos < 6) {
    invalido('telefono', 'Use teléfono de 6 a 25 caracteres con al menos 6 dígitos.');
  }
  return limpio;
}

export function patente(valor) {
  const resultado = texto(valor, 'patente', 12, { obligatorio: true }).toUpperCase();
  if (!/^[A-Z0-9-]{5,12}$/.test(resultado)) {
    invalido('patente', 'Use entre 5 y 12 letras, números o guiones.');
  }
  return resultado;
}

export function validarVehiculo(datos, ahora) {
  if (!TIPOS_VEHICULO.includes(datos.tipo)) invalido('tipo', 'Debe ser auto o moto.');
  if (!Number.isInteger(datos.anio) || datos.anio < 1980 || datos.anio > ahora.getUTCFullYear() + 1) {
    invalido('anio', 'Año de fabricación fuera de rango.');
  }
  if (!Number.isInteger(datos.capacidadPasajeros) ||
    datos.capacidadPasajeros < 1 || datos.capacidadPasajeros > (datos.tipo === 'moto' ? 1 : 6)) {
    invalido('capacidadPasajeros', 'La moto admite 1 pasajero; el auto, de 1 a 6.');
  }
  if (datos.tipo === 'moto' && datos.accesible) {
    invalido('accesible', 'La accesibilidad declarada sólo aplica a autos.');
  }
  if (datos.accesible !== undefined && typeof datos.accesible !== 'boolean') {
    invalido('accesible', 'Debe ser un booleano.');
  }
  return {
    tipo: datos.tipo,
    patente: patente(datos.patente),
    marca: texto(datos.marca, 'marca', 60, { obligatorio: true }),
    modelo: texto(datos.modelo, 'modelo', 60, { obligatorio: true }),
    anio: datos.anio,
    capacidadPasajeros: datos.capacidadPasajeros,
    accesible: datos.accesible ?? false,
  };
}

export function fechaISO(valor, campo = 'venceEn') {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    invalido(campo, 'Use una fecha YYYY-MM-DD.');
  }
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
    invalido(campo, 'La fecha no existe.');
  }
  return valor;
}

export function documentoVigente(documento, ahora) {
  return Boolean(documento && documento.venceEn >= ahora.toISOString().slice(0, 10));
}

export function validarPuntaje(valor) {
  if (!Number.isInteger(valor) || valor < 1 || valor > 5) {
    invalido('puntaje', 'Debe estar entre 1 y 5.');
  }
  return valor;
}

const LIMITE_POR_DEFECTO = 20;
const LIMITE_MAXIMO = 100;

function cursorInvalido() {
  throw new ErrorDeValidacion('CURSOR_INVALIDO', 'El cursor no es válido.', [
    { campo: 'cursor', mensaje: 'Debe ser un entero no negativo en texto.' },
  ]);
}

/**
 * El listado administrativo usa un cursor de texto que representa un desplazamiento, igual
 * que el historial de viajes. A diferencia de ese historial, un cursor mal formado no se
 * corrige en silencio: el contrato de administración responde `CURSOR_INVALIDO`.
 */
export function desplazamientoDeCursor(valor) {
  if (valor === undefined || valor === null) return 0;
  if (typeof valor !== 'string' || !/^\d+$/.test(valor)) cursorInvalido();
  const desplazamiento = Number(valor);
  if (!Number.isSafeInteger(desplazamiento) || desplazamiento < 0) cursorInvalido();
  return desplazamiento;
}

export function limiteDePagina(valor, { defecto = LIMITE_POR_DEFECTO, maximo = LIMITE_MAXIMO } = {}) {
  const limite = valor === undefined || valor === null ? defecto : Number(valor);
  if (!Number.isInteger(limite) || limite < 1 || limite > maximo) {
    throw new ErrorDeValidacion('LIMITE_INVALIDO', 'El límite no es válido.', [
      { campo: 'limite', mensaje: `Debe ser un entero entre 1 y ${maximo}.` },
    ]);
  }
  return limite;
}
