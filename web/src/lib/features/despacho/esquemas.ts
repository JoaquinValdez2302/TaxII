import { z } from 'zod';

const LIMITE_TEXTO_DIRECCION = 200;

function coordenada(campo: 'latitud' | 'longitud') {
  const min = campo === 'latitud' ? -90 : -180;
  const max = campo === 'latitud' ? 90 : 180;

  return z
    .string()
    .trim()
    .min(1, `Ingresá la ${campo}.`)
    .refine((valor) => Number.isFinite(Number(valor)), `La ${campo} debe ser un número.`)
    .transform((valor) => Number(valor))
    .refine(
      (valor) => valor >= min && valor <= max,
      `La ${campo} debe estar entre ${min} y ${max}.`
    );
}

const esquemaPunto = z.object({
  latitud: coordenada('latitud'),
  longitud: coordenada('longitud'),
  direccion: z
    .string()
    .trim()
    .max(
      LIMITE_TEXTO_DIRECCION,
      `La dirección no puede superar los ${LIMITE_TEXTO_DIRECCION} caracteres.`
    )
    .transform((valor) => (valor === '' ? null : valor))
});

export const esquemaRecorrido = z
  .object({
    origen: esquemaPunto,
    destino: esquemaPunto
  })
  .superRefine((datos, contexto) => {
    if (
      datos.origen.latitud === datos.destino.latitud &&
      datos.origen.longitud === datos.destino.longitud
    ) {
      contexto.addIssue({
        code: 'custom',
        path: ['destino', 'latitud'],
        message: 'El destino debe ser distinto del origen.'
      });
    }
  });

export const esquemaSolicitud = z
  .object({
    origen: esquemaPunto,
    destino: esquemaPunto,
    tipoVehiculo: z.enum(['auto', 'moto']).nullable(),
    plazas: z
      .number()
      .int('Las plazas deben ser un número entero.')
      .min(1, 'Debe haber al menos una plaza.')
      .max(6, 'El máximo es 6 plazas.'),
    accesible: z.boolean()
  })
  .superRefine((datos, contexto) => {
    if (
      datos.origen.latitud === datos.destino.latitud &&
      datos.origen.longitud === datos.destino.longitud
    ) {
      contexto.addIssue({
        code: 'custom',
        path: ['destino', 'latitud'],
        message: 'El destino debe ser distinto del origen.'
      });
    }
    if (datos.tipoVehiculo === 'moto' && datos.plazas > 1) {
      contexto.addIssue({
        code: 'custom',
        path: ['plazas'],
        message: 'Una moto admite una sola plaza.'
      });
    }
  });

export const esquemaCancelacionSolicitud = z.object({
  motivo: z
    .string()
    .trim()
    .min(5, 'El motivo debe tener al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar los 300 caracteres.')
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
