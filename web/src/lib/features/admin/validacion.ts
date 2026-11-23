import { z } from 'zod';
import type { EstadoHabilitacion } from './tipos.js';

/**
 * El filtro por conductor dueño se envía sólo cuando el texto ya es un UUID
 * completo: mientras se escribe una parte, el filtro se ignora y nunca se
 * consulta el backend con un identificador inválido.
 */
const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MENSAJE_UUID_INVALIDO =
  'Ingresá un UUID válido, por ejemplo 00000000-0000-4000-8000-000000000000.';

/** Mensaje de validación, o `undefined` si el campo está vacío o el UUID es correcto. */
export function mensajeIdInvalido(valor: string): string | undefined {
  const limpio = valor.trim();
  if (!limpio) {
    return undefined;
  }
  return PATRON_UUID.test(limpio) ? undefined : MENSAJE_UUID_INVALIDO;
}

/** UUID listo para enviar como filtro, o `undefined` si está vacío o es inválido. */
export function idDeFiltro(valor: string): string | undefined {
  const limpio = valor.trim();
  return PATRON_UUID.test(limpio) ? limpio : undefined;
}

/** El backend exige un motivo de 5 a 300 caracteres al registrar una decisión. */
export const esquemaHabilitacion = z.object({
  estado: z.enum(['pendiente', 'observado', 'habilitado', 'suspendido', 'rechazado'], {
    message: 'Elegí un estado de habilitación.'
  }),
  motivo: z
    .string()
    .trim()
    .min(5, 'El motivo debe tener al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar los 300 caracteres.')
});

export interface DatosHabilitacion {
  estado: EstadoHabilitacion;
  motivo: string;
}

export function erroresDeZod(error: z.ZodError): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const problema of error.issues) {
    const campo = problema.path.map(String).join('.');
    if (!resultado[campo]) {
      resultado[campo] = problema.message;
    }
  }
  return resultado;
}
