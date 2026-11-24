import { z } from 'zod';

const PATRON_IMPORTE = /^\d+(?:[.,]\d{1,2})?$/;
const PATRON_PORCENTAJE = /^\d{1,3}(?:[.,]\d{1,2})?$/;
const PATRON_DIA = /^\d{4}-\d{2}-\d{2}$/;
const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MENSAJE_UUID_INVALIDO =
  'Ingresá un UUID válido, por ejemplo 00000000-0000-4000-8000-000000000000.';
export const MENSAJE_DIA_INVALIDO = 'Ingresá una fecha real con formato AAAA-MM-DD.';

/** Acepta coma o punto decimal; el backend recibe siempre un número. */
function numero(valor: string): number {
  return Number(valor.replace(',', '.'));
}

function campoImporte(mensajeVacio: string, positivo = false) {
  return z
    .string()
    .trim()
    .min(1, mensajeVacio)
    .regex(
      PATRON_IMPORTE,
      positivo
        ? 'Usá un número mayor que cero con hasta dos decimales.'
        : 'Usá un número no negativo con hasta dos decimales.'
    )
    .refine(
      (valor) => {
        const importe = numero(valor);
        return Number.isFinite(importe) && (positivo ? importe > 0 : importe >= 0);
      },
      positivo ? 'Debe ser mayor que cero.' : 'Debe ser un importe no negativo.'
    )
    .transform(numero);
}

/**
 * Mismas reglas que el backend: moneda ISO de tres letras mayúsculas, importes
 * no negativos, tope de cancelación positivo y comisión entre 0 y 100. El
 * mínimo de la tarifa del viaje no se envía: se deriva de la base.
 */
export const esquemaParametrosTarifarios = z.object({
  moneda: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Usá un código ISO de tres letras mayúsculas, por ejemplo ARS.'),
  viaje: z.object({
    base: campoImporte('Ingresá la base del viaje.'),
    porKm: campoImporte('Ingresá el valor por kilómetro del viaje.'),
    porMinuto: campoImporte('Ingresá el valor por minuto del viaje.')
  }),
  cargoCancelacion: z.object({
    base: campoImporte('Ingresá la base del cargo por cancelación.'),
    porKm: campoImporte('Ingresá el valor por kilómetro del cargo por cancelación.'),
    maximo: campoImporte('Ingresá el tope del cargo por cancelación.', true)
  }),
  comisionPct: z
    .string()
    .trim()
    .min(1, 'Ingresá la comisión de la plataforma.')
    .regex(PATRON_PORCENTAJE, 'Usá un porcentaje con hasta dos decimales.')
    .refine((valor) => {
      const porcentaje = numero(valor);
      return Number.isFinite(porcentaje) && porcentaje >= 0 && porcentaje <= 100;
    }, 'La comisión debe estar entre 0 y 100.')
    .transform(numero)
});

export type DatosParametros = z.infer<typeof esquemaParametrosTarifarios>;

/** Reintegro: importe positivo y motivo de 5 a 300 caracteres. */
export const esquemaReintegro = z.object({
  importe: campoImporte('Ingresá el importe a reintegrar.', true),
  motivo: z
    .string()
    .trim()
    .min(5, 'El motivo debe tener al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar los 300 caracteres.')
});

export type DatosReintegro = z.infer<typeof esquemaReintegro>;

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

export function mensajeUuidInvalido(valor: string): string | undefined {
  const limpio = valor.trim();
  if (!limpio) {
    return undefined;
  }
  return PATRON_UUID.test(limpio) ? undefined : MENSAJE_UUID_INVALIDO;
}

/** UUID listo para enviar como filtro, o `undefined` si está vacío o es inválido. */
export function uuidDeFiltro(valor: string): string | undefined {
  const limpio = valor.trim();
  return PATRON_UUID.test(limpio) ? limpio : undefined;
}

/** Un día `AAAA-MM-DD` que además existe en el calendario. */
export function esDiaReal(valor: string): boolean {
  if (!PATRON_DIA.test(valor)) {
    return false;
  }
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function mensajeDiaInvalido(valor: string): string | undefined {
  const limpio = valor.trim();
  if (!limpio) {
    return undefined;
  }
  return esDiaReal(limpio) ? undefined : MENSAJE_DIA_INVALIDO;
}

/** Día listo para enviar como filtro, o `undefined` si está vacío o es inválido. */
export function diaDeFiltro(valor: string): string | undefined {
  const limpio = valor.trim();
  return esDiaReal(limpio) ? limpio : undefined;
}
