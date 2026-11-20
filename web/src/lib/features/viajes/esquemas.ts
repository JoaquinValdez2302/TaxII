import { z } from 'zod';

export const esquemaCancelacionViaje = z.object({
  motivo: z
    .string()
    .trim()
    .min(5, 'El motivo debe tener al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar los 300 caracteres.')
});

export const esquemaInicioViaje = z.object({
  codigoVerificacion: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Ingresá el código de 6 dígitos que te dio el pasajero.')
});

function numero(valor: string): number {
  return Number(valor.replace(',', '.'));
}

const distanciaRecorrida = z
  .string()
  .trim()
  .min(1, 'Ingresá la distancia recorrida.')
  .refine((valor) => {
    const cantidad = numero(valor);
    return Number.isFinite(cantidad) && cantidad >= 0 && cantidad <= 1_000_000;
  }, 'La distancia debe ser un número entre 0 y 1000000.')
  .transform(numero);

const duracionRecorrida = z
  .string()
  .trim()
  .refine((valor) => {
    if (valor === '') {
      return true;
    }
    const cantidad = numero(valor);
    return Number.isFinite(cantidad) && cantidad >= 0 && cantidad <= 86_400;
  }, 'La duración debe ser un número entre 0 y 86400 segundos.')
  .transform((valor) => (valor === '' ? undefined : numero(valor)));

export const esquemaFinalizacionViaje = z.object({
  distanciaMetros: distanciaRecorrida,
  duracionSegundos: duracionRecorrida,
  observaciones: z
    .string()
    .trim()
    .max(500, 'Las observaciones no pueden superar los 500 caracteres.')
    .transform((valor) => (valor === '' ? null : valor))
});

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
