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

/**
 * Filtros del panel de operación de solicitudes (M5). `activas` agrupa `buscando` y
 * `asignada`; `todas` no filtra por estado. `completada` no es un valor de filtro: sólo
 * aparece dentro de `todas`. El estado por omisión (`buscando`), el rango 1..100 del límite
 * y el formato del cursor se resuelven en el dominio, que devuelve `DATOS_INVALIDOS`,
 * `LIMITE_INVALIDO` y `CURSOR_INVALIDO`; Zod sólo rechaza valores desconocidos.
 */
export const esquemaListarSolicitudesOperacion = z.strictObject({
  estado: z.enum([
    'buscando', 'asignada', 'sin_conductores', 'cancelada', 'activas', 'todas',
  ]).optional(),
  clienteUsuarioId: z.uuid().optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

