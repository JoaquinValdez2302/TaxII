/**
 * Los filtros por usuario de las colas se envían sólo cuando el texto ya es un UUID
 * completo: mientras se escribe una parte, el filtro se ignora y no se consulta el backend
 * con un identificador inválido.
 */
const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MENSAJE_UUID_INVALIDO =
  'Ingresá un UUID válido, por ejemplo 00000000-0000-4000-8000-000000000000.';

/** Mensaje de validación, o `undefined` si el campo está vacío o el UUID es correcto. */
export function mensajeIdInvalido(valor: string): string | undefined {
  const limpio = valor.trim();
  if (!limpio) {
    return undefined;
  }
  return PATRON_UUID.test(limpio) ? undefined : MENSAJE_UUID_INVALIDO;
}

/** UUID listo para enviar como filtro, o `undefined` si está vacío o es inválido. */
export function idDeFiltro(valor: string): string | undefined {
  const limpio = valor.trim();
  return PATRON_UUID.test(limpio) ? limpio : undefined;
}
