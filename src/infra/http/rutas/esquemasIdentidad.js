import { z } from 'zod';

const ROLES_AUTORREGISTRO = ['pasajero', 'chofer'];

export const esquemaRegistro = z.strictObject({
  email: z.string().trim().pipe(z.email('Email inválido')).pipe(z.string().max(254)),
  nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  contrasena: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(72, 'La contraseña no puede superar los 72 caracteres'),
  rol: z.enum(ROLES_AUTORREGISTRO, 'Rol inválido'),
});

export const esquemaLogin = z.strictObject({
  email: z.string().min(1, 'El email es obligatorio').max(254),
  contrasena: z.string().min(1, 'La contraseña es obligatoria').max(200),
});

export const esquemaRefresco = z.strictObject({
  refresco: z.string().min(1, 'El token de refresco es obligatorio').max(512),
});

export const esquemaCuerpoVacio = z.strictObject({});

export const esquemaRecuperacion = z.strictObject({
  email: z.string().min(1, 'El email es obligatorio').max(254),
});

export const esquemaConfirmarRecuperacion = z.strictObject({
  token: z.string().min(1, 'El token es obligatorio').max(512),
  nuevaContrasena: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(72, 'La contraseña no puede superar los 72 caracteres'),
});

export const esquemaRevocar = z.strictObject({
  usuarioId: z.uuid('Identificador inválido').optional(),
});

export const esquemaParametrosUsuario = z.strictObject({
  id: z.uuid('Identificador inválido'),
});

export const esquemaCambiarEstado = z.strictObject({
  estado: z.enum(['activo', 'bloqueado'], 'Estado inválido'),
});
