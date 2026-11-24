import { z } from 'zod';
import { esDiaReal, MENSAJE_DIA_INVALIDO, MENSAJE_UUID_INVALIDO } from '../esquemas.js';

const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mismo tope que valida el backend para el período inclusivo. */
export const DIAS_MAXIMOS_LIQUIDACION = 366;

export const MENSAJE_PERIODO_INVERTIDO = 'La fecha final no puede ser anterior a la inicial.';
export const MENSAJE_PERIODO_LARGO = `El período no puede superar los ${DIAS_MAXIMOS_LIQUIDACION} días.`;

function diasInclusivos(desde: string, hasta: string): number {
  const inicio = Date.parse(`${desde}T00:00:00.000Z`);
  const fin = Date.parse(`${hasta}T00:00:00.000Z`);
  return Math.round((fin - inicio) / 86_400_000) + 1;
}

function campoDia(mensajeVacio: string) {
  return z.string().trim().min(1, mensajeVacio).refine(esDiaReal, MENSAJE_DIA_INVALIDO);
}

/**
 * Alta de una liquidación. Mismas reglas que el backend: UUID del conductor,
 * días reales `AAAA-MM-DD`, rango no invertido y hasta 366 días inclusivos.
 * El actor, el estado y los importes salen del servidor.
 */
export const esquemaLiquidacion = z
  .object({
    conductorUsuarioId: z
      .string()
      .trim()
      .min(1, 'Ingresá el UUID del conductor.')
      .regex(PATRON_UUID, MENSAJE_UUID_INVALIDO),
    desde: campoDia('Ingresá la fecha inicial del período.'),
    hasta: campoDia('Ingresá la fecha final del período.')
  })
  .refine(
    (datos) => !esDiaReal(datos.desde) || !esDiaReal(datos.hasta) || datos.hasta >= datos.desde,
    {
      message: MENSAJE_PERIODO_INVERTIDO,
      path: ['hasta']
    }
  )
  .refine(
    (datos) =>
      !esDiaReal(datos.desde) ||
      !esDiaReal(datos.hasta) ||
      diasInclusivos(datos.desde, datos.hasta) <= DIAS_MAXIMOS_LIQUIDACION,
    {
      message: MENSAJE_PERIODO_LARGO,
      path: ['hasta']
    }
  );

export type DatosLiquidacion = z.infer<typeof esquemaLiquidacion>;
