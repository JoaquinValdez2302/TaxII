import { solicitar, solicitarSinContenido } from '$lib/api/http.js';
import type {
  DatosActualizarMetodoPago,
  DatosRegistrarMetodoPago,
  MetodoPago,
  OrdenCobro,
  RespuestaMetodoPago,
  RespuestaMetodosPago,
  RespuestaOrdenCobro,
  RespuestaOrdenesViaje,
  RespuestaPagosPasajero
} from './tipos.js';

/**
 * Medios de pago del pasajero autenticado. El listado sólo trae métodos
 * activos; el token, el PAN y el CVV nunca forman parte de la respuesta.
 */
export async function listarMetodosPago(): Promise<MetodoPago[]> {
  const respuesta = await solicitar<RespuestaMetodosPago>('/tarifas/me/metodos-pago');
  return respuesta.metodos;
}

/**
 * Alta de un método simulado. La `Idempotency-Key` la genera el llamador una
 * vez por intención; `solicitar()` la conserva en el reintento interno tras un
 * 401 para que el backend no cree un segundo método.
 */
export async function registrarMetodoPago(
  datos: DatosRegistrarMetodoPago,
  claveIdempotencia: string
): Promise<MetodoPago> {
  const respuesta = await solicitar<RespuestaMetodoPago>('/tarifas/me/metodos-pago', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.metodo;
}

/** Alias y/o predeterminado. No usa `Idempotency-Key`: es idempotente por estado. */
export async function actualizarMetodoPago(
  metodoId: string,
  datos: DatosActualizarMetodoPago
): Promise<MetodoPago> {
  const respuesta = await solicitar<RespuestaMetodoPago>(
    `/tarifas/me/metodos-pago/${encodeURIComponent(metodoId)}`,
    {
      method: 'PATCH',
      cuerpo: datos
    }
  );
  return respuesta.metodo;
}

/** Borrado lógico; responde `204 No Content`. */
export async function eliminarMetodoPago(metodoId: string): Promise<void> {
  await solicitarSinContenido(`/tarifas/me/metodos-pago/${encodeURIComponent(metodoId)}`, {
    method: 'DELETE'
  });
}

/**
 * Historial propio de órdenes de cobro, en orden `creadoEn DESC, id DESC`.
 * El pagador sale del token: nunca se envía un identificador de usuario.
 */
export async function listarPagosPasajero({
  limite,
  cursor
}: {
  limite: number;
  cursor?: string | null;
}): Promise<RespuestaPagosPasajero> {
  const parametros = new URLSearchParams({ limite: String(limite) });
  if (cursor !== undefined && cursor !== null) {
    parametros.set('cursor', cursor);
  }
  return solicitar<RespuestaPagosPasajero>(`/tarifas/me/pagos?${parametros.toString()}`);
}

/**
 * Órdenes de cobro de un viaje con el resumen de su tarifa. Un viaje sin
 * órdenes responde `404 ORDEN_NO_ENCONTRADA` al pagador y al chofer; la
 * consulta de TanStack lo traduce a una lista vacía.
 */
export function obtenerOrdenesDelViaje(viajeId: string): Promise<RespuestaOrdenesViaje> {
  return solicitar<RespuestaOrdenesViaje>(`/tarifas/viajes/${encodeURIComponent(viajeId)}`);
}

/**
 * Paga o reintenta una orden pendiente contra la pasarela simulada. El cuerpo
 * sólo se envía cuando se elige un método; omitirlo deja que el backend use el
 * predeterminado. La `Idempotency-Key` la genera el llamador una vez por
 * intento y sobrevive a los rechazos.
 */
export async function pagarOrden(
  ordenId: string,
  metodoPagoId: string | undefined,
  claveIdempotencia: string
): Promise<OrdenCobro> {
  const respuesta = await solicitar<RespuestaOrdenCobro>(
    `/tarifas/me/ordenes/${encodeURIComponent(ordenId)}/pago`,
    {
      method: 'POST',
      cuerpo: metodoPagoId ? { metodoPagoId } : undefined,
      idempotencyKey: claveIdempotencia
    }
  );
  return respuesta.orden;
}
