import { z } from 'zod';
import { mismoPunto } from '$lib/features/despacho/coordenadas.js';
import { esquemaPunto } from '$lib/features/despacho/esquemas.js';
import type { CotizacionIncorporacion } from './tipos.js';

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const esquemaIdentificadorViaje = z
  .string()
  .trim()
  .min(1, 'Ingresá el identificador del viaje.')
  .regex(UUID, 'El identificador del viaje no es un UUID válido.');

/** Mismo cuerpo para cotizar e incorporar: origen y destino, sin `clienteUsuarioId`. */
export const esquemaIncorporacion = z
  .object({
    viajeId: esquemaIdentificadorViaje,
    origen: esquemaPunto,
    destino: esquemaPunto
  })
  .superRefine((datos, contexto) => {
    if (mismoPunto(datos.origen, datos.destino)) {
      contexto.addIssue({
        code: 'custom',
        path: ['destino', 'latitud'],
        message: 'El destino debe ser distinto del origen.'
      });
    }
  });

export type DatosIncorporacion = z.infer<typeof esquemaIncorporacion>;

/** La cotización se muestra y habilita la confirmación sólo si trae lo mínimo necesario. */
export function esCotizacionUtilizable(cotizacion: CotizacionIncorporacion | null): boolean {
  if (!cotizacion) {
    return false;
  }
  return (
    Number.isFinite(cotizacion.importe) &&
    cotizacion.importe >= 0 &&
    cotizacion.moneda.length > 0 &&
    Number.isInteger(cotizacion.cantidadPasajeros) &&
    Number.isInteger(cotizacion.capacidadPasajeros) &&
    Number.isInteger(cotizacion.lugaresDisponibles)
  );
}
