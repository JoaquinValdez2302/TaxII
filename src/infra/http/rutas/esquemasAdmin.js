import { z } from 'zod';
import { ESTADOS_USUARIO_VALIDOS, ROLES_VALIDOS } from '../../../dominio/identidad/Usuario.js';

/**
 * Listado administrativo de cuentas (`GET /admin/usuarios`). Los filtros son opcionales.
 * El rango 1..100 del límite y el formato del cursor se validan además en el dominio, que
 * devuelve `LIMITE_INVALIDO` y `CURSOR_INVALIDO`; Zod sólo rechaza valores que no son
 * numéricos y campos desconocidos (`DATOS_INVALIDOS`).
 */
export const esquemaListarUsuariosAdministracion = z.strictObject({
  rol: z.enum(ROLES_VALIDOS).optional(),
  estado: z.enum(ESTADOS_USUARIO_VALIDOS).optional(),
  buscar: z.string().trim().max(100).optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

/**
 * Alta administrativa de cuentas (`POST /admin/usuarios`). Las restricciones de forma son
 * las mismas que las del registro público; lo que cambia es `rol`, que acá admite los cuatro
 * roles y no sólo los de autorregistro. El dominio vuelve a validar el rol, porque el caso
 * de uso también se puede invocar fuera de HTTP.
 */
export const esquemaAltaDeUsuario = z.strictObject({
  email: z.string().trim().pipe(z.email('Email inválido')).pipe(z.string().max(254)),
  nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  contrasena: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(72, 'La contraseña no puede superar los 72 caracteres'),
  rol: z.enum(ROLES_VALIDOS, 'Rol inválido'),
});
