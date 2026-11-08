import { ErrorDeValidacion } from '../errores.js';
import { TIPOS_VEHICULO } from '../conductores/modelos.js';
import { DECISIONES_OFERTA } from './modelos.js';

const DISTANCIA_MINIMA_METROS = 50;

function invalido(campo, mensaje) {
  throw new ErrorDeValidacion('DATO_DESPACHO_INVALIDO', 'Los datos del despacho no son válidos.', [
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

export function punto(valor, campo) {
  if (!valor || typeof valor !== 'object') invalido(campo, 'Debe indicar latitud y longitud.');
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

export function tipoVehiculoOpcional(valor) {
  if (valor === null || valor === undefined) return null;
  if (!TIPOS_VEHICULO.includes(valor)) invalido('tipoVehiculo', 'Debe ser auto o moto.');
  return valor;
}

export function plazasSolicitadas(valor, tipoVehiculo) {
  const plazas = valor ?? 1;
  if (!Number.isInteger(plazas) || plazas < 1 || plazas > 6) {
    invalido('plazas', 'Debe ser un entero entre 1 y 6.');
  }
  if (tipoVehiculo === 'moto' && plazas > 1) {
    invalido('plazas', 'Una moto admite una sola plaza.');
  }
  return plazas;
}

export function bandera(valor, campo) {
  if (valor === null || valor === undefined) return false;
  if (typeof valor !== 'boolean') invalido(campo, 'Debe ser verdadero o falso.');
  return valor;
}

export function decisionOferta(valor) {
  if (!DECISIONES_OFERTA.includes(valor)) {
    invalido('decision', 'Debe ser aceptada o rechazada.');
  }
  return valor;
}

export function motivo(valor, campo = 'motivo') {
  const limpio = texto(valor, campo, 300, { obligatorio: true });
  if (limpio.length < 5) invalido(campo, 'Debe tener al menos 5 caracteres.');
  return limpio;
}

export function recorridoValido({ origen, destino, distanciaMetros }) {
  if (origen.latitud === destino.latitud && origen.longitud === destino.longitud) {
    invalido('destino', 'El destino debe ser distinto del origen.');
  }
  if (Number.isFinite(distanciaMetros) && distanciaMetros < DISTANCIA_MINIMA_METROS) {
    invalido('destino', `El recorrido debe superar los ${DISTANCIA_MINIMA_METROS} metros.`);
  }
  return true;
}
