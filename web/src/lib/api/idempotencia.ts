/**
 * Genera una clave apta para `Idempotency-Key` (patrón del contrato:
 * `^[A-Za-z0-9._:-]+$`, máximo 128 caracteres).
 *
 * Debe crearse una vez por intención y reutilizarse en todos los reintentos.
 * `solicitar()` reenvía la misma clave al reintentar tras un 401.
 */
export function crearClaveIdempotencia(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `taxii-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function esClaveIdempotenciaValida(clave: string): boolean {
  return /^[A-Za-z0-9._:-]{1,128}$/.test(clave);
}
