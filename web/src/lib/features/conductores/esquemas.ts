import { z } from 'zod';

const REGEX_TELEFONO = /^[+0-9 ()-]+$/;
const REGEX_PATENTE = /^[A-Z0-9-]{5,12}$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ANIO_MINIMO = 1980;
const ANIO_MAXIMO = new Date().getUTCFullYear() + 1;

function telefonoValido(valor: string): boolean {
  if (valor === '') {
    return true;
  }
  const digitos = (valor.match(/\d/g) ?? []).length;
  return valor.length <= 25 && REGEX_TELEFONO.test(valor) && digitos >= 6;
}

function fechaValida(valor: string): boolean {
  if (!REGEX_FECHA.test(valor)) {
    return false;
  }
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export const esquemaPerfilConductor = z.object({
  telefono: z
    .string()
    .trim()
    .refine(
      telefonoValido,
      'Usá entre 6 y 25 caracteres con al menos 6 dígitos y sólo +, números, espacios, paréntesis o guiones.'
    )
    .transform((valor) => (valor === '' ? null : valor)),
  biografia: z
    .string()
    .trim()
    .max(300, 'La biografía no puede superar los 300 caracteres.')
    .transform((valor) => (valor === '' ? null : valor))
});

export const esquemaVehiculo = z
  .object({
    tipo: z.enum(['auto', 'moto'], 'Elegí auto o moto.'),
    patente: z
      .string()
      .trim()
      .transform((valor) => valor.toUpperCase())
      .refine((valor) => REGEX_PATENTE.test(valor), 'Usá entre 5 y 12 letras, números o guiones.'),
    marca: z
      .string()
      .trim()
      .min(1, 'Ingresá la marca.')
      .max(60, 'La marca no puede superar los 60 caracteres.'),
    modelo: z
      .string()
      .trim()
      .min(1, 'Ingresá el modelo.')
      .max(60, 'El modelo no puede superar los 60 caracteres.'),
    anio: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Ingresá un año de 4 dígitos.')
      .transform((valor) => Number(valor))
      .refine(
        (valor) => valor >= ANIO_MINIMO && valor <= ANIO_MAXIMO,
        `El año debe estar entre ${ANIO_MINIMO} y ${ANIO_MAXIMO}.`
      ),
    capacidadPasajeros: z
      .enum(['1', '2', '3', '4', '5', '6'], 'Elegí una capacidad válida.')
      .transform((valor) => Number(valor)),
    accesible: z.boolean()
  })
  .superRefine((datos, contexto) => {
    if (datos.tipo === 'moto' && datos.capacidadPasajeros > 1) {
      contexto.addIssue({
        code: 'custom',
        path: ['capacidadPasajeros'],
        message: 'Una moto admite una sola plaza.'
      });
    }
    if (datos.tipo === 'moto' && datos.accesible) {
      contexto.addIssue({
        code: 'custom',
        path: ['accesible'],
        message: 'La accesibilidad sólo aplica a autos.'
      });
    }
  });

export const esquemaDocumentoConductor = z.object({
  referencia: z
    .string()
    .trim()
    .min(1, 'Ingresá la referencia del documento.')
    .max(120, 'La referencia no puede superar los 120 caracteres.'),
  venceEn: z.string().trim().refine(fechaValida, 'Usá una fecha real en formato YYYY-MM-DD.')
});

export const esquemaDisponibilidad = z
  .object({
    conectado: z.boolean(),
    disponible: z.boolean(),
    vehiculoId: z
      .string()
      .trim()
      .transform((valor) => (valor === '' ? null : valor))
  })
  .superRefine((datos, contexto) => {
    if (datos.disponible && !datos.conectado) {
      contexto.addIssue({
        code: 'custom',
        path: ['disponible'],
        message: 'No podés estar disponible si estás desconectado.'
      });
    }
    if (datos.disponible && !datos.vehiculoId) {
      contexto.addIssue({
        code: 'custom',
        path: ['vehiculoId'],
        message: 'Elegí un vehículo habilitado para estar disponible.'
      });
    }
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
