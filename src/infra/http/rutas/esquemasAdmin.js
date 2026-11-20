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
