import { z } from 'zod';

const TIPOS_DIRECCION = ['origen', 'destino', 'ambos'];
const TIPOS_VEHICULO = ['auto', 'moto', 'cualquiera'];
const CANALES_COMUNICACION = ['email', 'push', 'sms'];

const coordenada = z.coerce.number().nullable().optional();

export const esquemaPerfil = z.strictObject({
  telefono: z.string().trim().max(20).nullable().optional(),
  fechaNacimiento: z.string().trim().max(10).nullable().optional(),
});

export const esquemaDireccionCrear = z.strictObject({
  etiqueta: z.string().trim().min(1).max(50),
  direccion: z.string().trim().min(1).max(200),
  tipo: z.enum(TIPOS_DIRECCION, 'Tipo de dirección inválido').optional(),
  latitud: coordenada,
  longitud: coordenada,
  favorita: z.boolean().optional(),
});

export const esquemaDireccionActualizar = z.strictObject({
  etiqueta: z.string().trim().min(1).max(50).optional(),
  direccion: z.string().trim().min(1).max(200).optional(),
  tipo: z.enum(TIPOS_DIRECCION, 'Tipo de dirección inválido').optional(),
  latitud: coordenada,
  longitud: coordenada,
  favorita: z.boolean().optional(),
});

export const esquemaPreferencias = z.strictObject({
  tipoVehiculo: z.enum(TIPOS_VEHICULO, 'Tipo de vehículo inválido').optional(),
  canalComunicacion: z
    .enum(CANALES_COMUNICACION, 'Canal de comunicación inválido')
    .optional(),
  requiereAccesibilidad: z.boolean().optional(),
  detalleAccesibilidad: z.string().trim().max(200).nullable().optional(),
});

export const esquemaHistorialViajes = z.strictObject({
  limite: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(200).optional(),
});

export const esquemaCalificacion = z.strictObject({
  viajeId: z.uuid('Identificador de viaje inválido'),
  puntaje: z.coerce.number().int().min(1).max(5),
  comentario: z.string().trim().max(500).optional(),
});

export const esquemaListarCalificaciones = z.strictObject({
  limite: z.coerce.number().int().min(1).max(100).default(50),
});

export const esquemaParametrosCliente = z.strictObject({
  usuarioId: z.uuid('Identificador inválido'),
});

export const esquemaParametrosDireccion = z.strictObject({
  direccionId: z.uuid('Identificador inválido'),
});
