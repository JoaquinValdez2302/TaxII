import { ErrorDeValidacion } from '../errores.js';

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LARGO_MAXIMO_EMAIL = 254;
const LARGO_MINIMO_CONTRASENA = 8;
const LARGO_MAXIMO_CONTRASENA = 72;

export function normalizarEmail(email) {
  if (typeof email !== 'string') {
    throw new ErrorDeValidacion('EMAIL_INVALIDO', 'El email es obligatorio.', [
      { campo: 'email', mensaje: 'Debe ser un texto.' },
    ]);
  }

  const normalizado = email.trim().toLowerCase();

  if (
    normalizado.length === 0 ||
    normalizado.length > LARGO_MAXIMO_EMAIL ||
    !REGEX_EMAIL.test(normalizado)
  ) {
    throw new ErrorDeValidacion('EMAIL_INVALIDO', 'El email no tiene un formato válido.', [
      { campo: 'email', mensaje: 'Formato de email inválido.' },
    ]);
  }

  return normalizado;
}

export function validarNombre(nombre) {
  if (typeof nombre !== 'string') {
    throw new ErrorDeValidacion('NOMBRE_INVALIDO', 'El nombre es obligatorio.', [
      { campo: 'nombre', mensaje: 'Debe ser un texto.' },
    ]);
  }

  const limpio = nombre.trim();

  if (limpio.length < 2 || limpio.length > 100) {
    throw new ErrorDeValidacion('NOMBRE_INVALIDO', 'El nombre debe tener entre 2 y 100 caracteres.', [
      { campo: 'nombre', mensaje: 'Longitud fuera de rango.' },
    ]);
  }

  return limpio;
}

export function validarContrasena(contrasena, campo = 'contrasena') {
  if (typeof contrasena !== 'string') {
    throw new ErrorDeValidacion('CONTRASENA_INVALIDA', 'La contraseña es obligatoria.', [
      { campo, mensaje: 'Debe ser un texto.' },
    ]);
  }

  if (
    contrasena.length < LARGO_MINIMO_CONTRASENA ||
    contrasena.length > LARGO_MAXIMO_CONTRASENA
  ) {
    throw new ErrorDeValidacion(
      'CONTRASENA_INVALIDA',
      `La contraseña debe tener entre ${LARGO_MINIMO_CONTRASENA} y ${LARGO_MAXIMO_CONTRASENA} caracteres.`,
      [{ campo, mensaje: 'Longitud fuera de rango.' }],
    );
  }

  if (!/[a-z]/.test(contrasena)) {
    throw new ErrorDeValidacion(
      'CONTRASENA_INVALIDA',
      'La contraseña debe incluir al menos una letra minúscula.',
      [{ campo, mensaje: 'Falta una letra minúscula.' }],
    );
  }

  if (!/[A-Z]/.test(contrasena)) {
    throw new ErrorDeValidacion(
      'CONTRASENA_INVALIDA',
      'La contraseña debe incluir al menos una letra mayúscula.',
      [{ campo, mensaje: 'Falta una letra mayúscula.' }],
    );
  }

  if (!/[0-9]/.test(contrasena)) {
    throw new ErrorDeValidacion(
      'CONTRASENA_INVALIDA',
      'La contraseña debe incluir al menos un número.',
      [{ campo, mensaje: 'Falta un número.' }],
    );
  }

  return contrasena;
}
