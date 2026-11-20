import { z } from 'zod';

/**
 * Filtros del panel de operación. El estado por omisión (`activo`), el rango 1..100 del
 * límite y el formato del cursor se resuelven en el dominio, que devuelve
 * `LIMITE_INVALIDO` y `CURSOR_INVALIDO`; Zod sólo rechaza valores desconocidos o que no
 * son numéricos con `DATOS_INVALIDOS`.
 */
export const esquemaListarViajesOperacion = z.strictObject({
  estado: z.enum(['activo', 'finalizado', 'cancelado', 'todos']).optional(),
  conductorUsuarioId: z.uuid().optional(),
  clienteUsuarioId: z.uuid().optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});
