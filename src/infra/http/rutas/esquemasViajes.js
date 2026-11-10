import { z } from 'zod';

export const esquemaCrearViaje = z.strictObject({
  solicitudId: z.uuid(),
});

export const esquemaInicio = z.strictObject({
  codigoVerificacion: z.string().trim().regex(/^\d{6}$/, 'Debe ser un código de 6 dígitos'),
});

export const esquemaFinalizacion = z.strictObject({
  distanciaMetros: z.number().min(0).max(1_000_000),
  duracionSegundos: z.number().min(0).max(86_400).optional(),
  observaciones: z.string().trim().max(500).nullable().optional(),
});

export const esquemaCancelacionViaje = z.strictObject({
  motivo: z.string().trim().min(5).max(300),
});

const puntoCompartido = z.strictObject({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  direccion: z.string().trim().max(200).nullable().optional(),
});

export const esquemaIncorporacion = z.strictObject({
  origen: puntoCompartido,
  destino: puntoCompartido,
});

export const parametroViaje = z.strictObject({
  viajeId: z.uuid('Identificador de viaje inválido'),
});

export const consultaTransiciones = z.strictObject({
  desdeSecuencia: z.coerce.number().int().min(0).optional(),
});
