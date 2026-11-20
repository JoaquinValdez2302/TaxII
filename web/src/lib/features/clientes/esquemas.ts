import { z } from 'zod';
import { CANALES_COMUNICACION, TIPOS_DIRECCION, TIPOS_VEHICULO } from './constantes.js';

const REGEX_TELEFONO = /^[+0-9 ()-]+$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function fechaNacimientoValida(valor: string): boolean {
  if (valor === '') {
    return true;
  }
  if (!REGEX_FECHA.test(valor)) {
    return false;
  }

  const fecha = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
    return false;
  }

  return valor <= new Date().toISOString().slice(0, 10);
}

function telefonoValido(valor: string): boolean {
  if (valor === '') {
    return true;
  }
  const digitos = (valor.match(/\d/g) ?? []).length;
  return valor.length >= 6 && REGEX_TELEFONO.test(valor) && digitos >= 6;
}

export const esquemaPerfil = z.object({
  telefono: z
    .string()
    .trim()
    .max(20, 'El teléfono no puede superar los 20 caracteres.')
    .refine(telefonoValido, 'Usá entre 6 y 20 caracteres con al menos 6 dígitos.')
    .transform((valor) => (valor === '' ? null : valor)),
  fechaNacimiento: z
    .string()
    .trim()
    .max(10, 'Usá el formato YYYY-MM-DD.')
    .refine(fechaNacimientoValida, 'Usá una fecha real en formato YYYY-MM-DD, no futura.')
    .transform((valor) => (valor === '' ? null : valor))
});

const coordenada = z
  .string()
  .trim()
  .refine(
    (valor) => valor === '' || Number.isFinite(Number(valor)),
    'Ingresá un número válido o dejà el campo vacío.'
  )
  .transform((valor) => (valor === '' ? null : Number(valor)));

const baseDireccion = z.object({
  etiqueta: z
    .string()
    .trim()
    .min(1, 'Ingresá una etiqueta.')
    .max(50, 'La etiqueta no puede superar los 50 caracteres.'),
  direccion: z
    .string()
    .trim()
    .min(1, 'Ingresá una dirección.')
    .max(200, 'La dirección no puede superar los 200 caracteres.'),
  tipo: z.enum(TIPOS_DIRECCION, 'Elegí un tipo de dirección válido.'),
  latitud: coordenada,
  longitud: coordenada,
  favorita: z.boolean()
});

export const esquemaDireccion = baseDireccion.superRefine((datos, contexto) => {
  const tieneLatitud = datos.latitud !== null;
  const tieneLongitud = datos.longitud !== null;

  if (tieneLatitud !== tieneLongitud) {
    contexto.addIssue({
      code: 'custom',
      path: [tieneLatitud ? 'longitud' : 'latitud'],
      message: 'Completá latitud y longitud juntas.'
    });
  }

  if (datos.latitud !== null && (datos.latitud < -90 || datos.latitud > 90)) {
    contexto.addIssue({
      code: 'custom',
      path: ['latitud'],
      message: 'La latitud debe estar entre -90 y 90.'
    });
  }

  if (datos.longitud !== null && (datos.longitud < -180 || datos.longitud > 180)) {
    contexto.addIssue({
      code: 'custom',
      path: ['longitud'],
      message: 'La longitud debe estar entre -180 y 180.'
    });
  }
});

export const esquemaPreferencias = z
  .object({
    tipoVehiculo: z.enum(TIPOS_VEHICULO, 'Elegí un tipo de vehículo válido.'),
    canalComunicacion: z.enum(CANALES_COMUNICACION, 'Elegí un canal de comunicación válido.'),
    requiereAccesibilidad: z.boolean(),
    detalleAccesibilidad: z
      .string()
      .trim()
      .max(200, 'El detalle no puede superar los 200 caracteres.')
      .transform((valor) => (valor === '' ? null : valor))
  })
  .transform((datos) => ({
    ...datos,
    detalleAccesibilidad: datos.requiereAccesibilidad ? datos.detalleAccesibilidad : null
  }));

export const esquemaCalificacion = z.object({
  viajeId: z.string().uuid('El identificador del viaje no es válido.'),
  puntaje: z
    .number()
    .int('El puntaje debe ser un número entero.')
    .min(1, 'Elegí al menos una estrella.')
    .max(5, 'El puntaje máximo es 5.'),
  comentario: z
    .string()
    .trim()
    .max(500, 'El comentario no puede superar los 500 caracteres.')
    .transform((valor) => (valor === '' ? undefined : valor))
});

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
