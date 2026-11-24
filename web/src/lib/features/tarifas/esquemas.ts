import { z } from 'zod';
import { LARGO_MAXIMO_ALIAS } from './constantes.js';
import { TOKENS_SIMULADOS } from './tipos.js';

/**
 * Mismas reglas que el backend: token de la tabla cerrada de la pasarela
 * simulada y alias opcional recortado de hasta 50 caracteres. No hay campos de
 * PAN, CVV, vencimiento ni titular.
 */
export const esquemaNuevoMetodoPago = z.object({
  token: z.enum(TOKENS_SIMULADOS, { message: 'Elegí una tarjeta simulada.' }),
  alias: z
    .string()
    .trim()
    .max(LARGO_MAXIMO_ALIAS, 'El alias no puede superar los 50 caracteres.')
    .transform((valor) => (valor === '' ? undefined : valor))
});

/** El backend no permite dejar el alias vacío con un PATCH: se exige 1..50. */
export const esquemaAlias = z
  .string()
  .trim()
  .min(1, 'Ingresá un alias de entre 1 y 50 caracteres.')
  .max(LARGO_MAXIMO_ALIAS, 'El alias no puede superar los 50 caracteres.');

export function erroresDeZod(error: z.ZodError): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const problema of error.issues) {
    const campo = problema.path[0];
    if (typeof campo === 'string' && !resultado[campo]) {
      resultado[campo] = problema.message;
    }
  }
  return resultado;
}
