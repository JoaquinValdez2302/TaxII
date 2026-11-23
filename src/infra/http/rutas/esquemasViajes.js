import { z } from 'zod';

export const esquemaCrearViaje = z.strictObject({
  solicitudId: z.uuid(),
});

/**
 * RF-6.4 y RF-8.3. El inicio admite exactamente una prueba: el código de 6 dígitos o el
 * token QR opaco emitido por el pasajero. `strictObject` rechaza campos desconocidos y el
 * `superRefine` exige uno y sólo uno de los dos.
 */
export const esquemaInicio = z.strictObject({
  codigoVerificacion: z.string().trim().regex(/^\d{6}$/, 'Debe ser un código de 6 dígitos')
    .optional(),
  qrToken: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/, 'Debe ser un token QR válido')
    .optional(),
}).superRefine((datos, ctx) => {
  const conCodigo = datos.codigoVerificacion !== undefined;
  const conQr = datos.qrToken !== undefined;
  if (conCodigo === conQr) {
    ctx.addIssue({
      code: 'custom',
      message: 'Debe enviarse exactamente uno entre codigoVerificacion y qrToken.',
      path: [],
    });
  }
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
