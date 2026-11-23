import { z } from 'zod';
import {
  MOTIVOS_TICKET, TIPOS_REFERENCIA_TICKET, TRANSICIONES_TICKET,
} from '../../../dominio/notificaciones/modelos.js';

/**
 * M8 — Notificaciones, documentos y soporte. Mismo estilo que `esquemasTarifas.js`: los
 * valores posibles viven en el dominio (`modelos.js`) y acá se replican en el borde HTTP para
 * que un cuerpo mal formado responda `400 DATOS_INVALIDOS` antes de llegar al dominio.
 * `strictObject` rechaza campos desconocidos, incluidas claves de contaminación de prototipo.
 */

/** Parámetro `:id` de notificaciones, comprobantes y tickets. */
export const esquemaUuid = z.strictObject({
  id: z.uuid('Identificador inválido'),
});

/** Parámetro `:viajeId` de los documentos asociados a un viaje. */
export const parametroViajeDocumentos = z.strictObject({
  viajeId: z.uuid('Identificador de viaje inválido'),
});

/**
 * Listado de notificaciones propias. `antesDe` es un cursor de instante exclusivo (ISO
 * datetime) para paginar hacia atrás; el orden es `creadoEn DESC, id DESC` y lo impone el
 * repositorio.
 */
export const consultaNotificaciones = z.strictObject({
  limite: z.coerce.number().int().min(1).max(100).default(20),
  antesDe: z.iso.datetime().optional(),
});

/** Listado de comprobantes propios; sólo paginación, sin filtros de dueño. */
export const consultaComprobantes = z.strictObject({
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

/** Listado de tickets propios (o todos, para el personal de operación). */
export const consultaTickets = z.strictObject({
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Cuerpo vacío estricto de los POST sin datos (`reenviar`, `pago` de liquidaciones): cualquier
 * campo desconocido, incluidas claves de contaminación de prototipo, responde
 * `400 DATOS_INVALIDOS`.
 */
export const esquemaCuerpoVacio = z.strictObject({});

/**
 * RF-8.7. Apertura de un ticket de soporte. La referencia a un viaje exige su identificador y
 * la pertenencia se resuelve en el dominio contra los participantes del viaje; `general` no
 * lleva referencia. El `superRefine` repite la regla de dos campos del dominio en el borde.
 */
export const esquemaAbrirTicket = z
  .strictObject({
    referenciaTipo: z.enum(TIPOS_REFERENCIA_TICKET, 'Tipo de referencia inválido'),
    referenciaId: z.uuid('Identificador de viaje inválido').optional(),
    motivo: z.enum(MOTIVOS_TICKET, 'Motivo de ticket inválido'),
    descripcion: z.string().trim().min(1).max(1000),
  })
  .superRefine((datos, ctx) => {
    if (datos.referenciaTipo === 'viaje' && datos.referenciaId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['referenciaId'],
        message: 'Un ticket de viaje exige el identificador del viaje.',
      });
    }
  });

/**
 * RF-8.7, ADR 13 (decisión 5). Transición de un ticket por el personal de operación. Los
 * nombres admitidos salen de la máquina de estados del dominio; `asignadoAUsuarioId` sólo
 * aplica a `atender` y el dominio lo resuelve contra el actor cuando se omite.
 */
export const esquemaCambiarEstadoTicket = z.strictObject({
  transicion: z.enum(Object.keys(TRANSICIONES_TICKET), 'Transición de ticket inválida'),
  asignadoAUsuarioId: z.uuid('Identificador de usuario inválido').optional(),
});
