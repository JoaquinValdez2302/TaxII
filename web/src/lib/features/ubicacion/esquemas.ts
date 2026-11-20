import { z } from 'zod';

function coordenada(minimo: number, maximo: number, etiqueta: string) {
  return z
    .string()
    .trim()
    .min(1, `Ingresá la ${etiqueta}.`)
    .refine((valor) => {
      const numero = Number(valor.replace(',', '.'));
      return Number.isFinite(numero) && numero >= minimo && numero <= maximo;
    }, `La ${etiqueta} debe ser un número entre ${minimo} y ${maximo}.`)
    .transform((valor) => Number(valor.replace(',', '.')));
}

export const esquemaCoordenadasManuales = z.object({
  latitud: coordenada(-90, 90, 'latitud'),
  longitud: coordenada(-180, 180, 'longitud')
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
