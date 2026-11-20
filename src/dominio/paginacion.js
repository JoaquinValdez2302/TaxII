import { ErrorDeValidacion } from './errores.js';

/**
 * Reglas comunes de paginación por cursor-desplazamiento. Las comparten la cola de
 * habilitación de M3 (`GET /admin/conductores`, `GET /admin/vehiculos`) y el panel de
 * operación de M6 (`GET /operador/viajes`), para que el contrato sea el mismo sin que un
 * módulo del dominio importe las reglas de otro.
 */

export const LIMITE_POR_DEFECTO = 20;
export const LIMITE_MAXIMO = 100;

function cursorInvalido() {
  throw new ErrorDeValidacion('CURSOR_INVALIDO', 'El cursor no es válido.', [
    { campo: 'cursor', mensaje: 'Debe ser un entero no negativo en texto.' },
  ]);
}

/**
 * El cursor es un texto que representa un desplazamiento. A diferencia del historial de
 * viajes, un cursor mal formado no se corrige en silencio: el contrato responde
 * `CURSOR_INVALIDO`.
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
