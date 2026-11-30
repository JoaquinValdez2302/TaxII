import { z } from 'zod';

export const esquemaRegistroPosicion = z.strictObject({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  exactitudMetros: z.number().min(0).nullable().optional(),
  rumbo: z.number().min(0).lt(360).nullable().optional(),
  registradaEn: z.string().datetime({ offset: true }).optional(),
});

export const esquemaCercanos = z.strictObject({
  latitud: z.coerce.number().min(-90).max(90),
  longitud: z.coerce.number().min(-180).max(180),
  radio: z.coerce.number().positive().max(100_000).optional(),
  tipoVehiculo: z.enum(['auto', 'moto']).optional(),
  plazas: z.coerce.number().int().min(1).max(6).default(1),
  accesible: z
    .enum(['true', 'false'])
    .default('false')
    .transform((valor) => valor === 'true'),
});

/**
 * Mismos filtros que `esquemaCercanos` menos `radio`: el conteo que ve el pasajero usa el
 * radio configurado del sistema y no uno que venga en la consulta, para que no se pueda
 * barrer la ciudad entera con un parámetro.
 */
export const esquemaConteoCercanos = z.strictObject({
  latitud: z.coerce.number().min(-90).max(90),
  longitud: z.coerce.number().min(-180).max(180),
  tipoVehiculo: z.enum(['auto', 'moto']).optional(),
  plazas: z.coerce.number().int().min(1).max(6).default(1),
  accesible: z
    .enum(['true', 'false'])
    .default('false')
    .transform((valor) => valor === 'true'),
});

export const esquemaEta = z.strictObject({
  origenLatitud: z.coerce.number().min(-90).max(90),
  origenLongitud: z.coerce.number().min(-180).max(180),
  destinoLatitud: z.coerce.number().min(-90).max(90),
  destinoLongitud: z.coerce.number().min(-180).max(180),
});

export const esquemaGeocodificacion = z.strictObject({
  direccion: z.string().trim().min(1).max(200),
});

export const parametroConductor = z.strictObject({ usuarioId: z.uuid('Identificador de conductor inválido') });
