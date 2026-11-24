import { solicitar } from '$lib/api/http.js';
import type {
  FiltrosLiquidaciones,
  LiquidacionEntrada,
  RespuestaCrearLiquidacion,
  RespuestaLiquidacionDetalle,
  RespuestaLiquidaciones,
  RespuestaPagoLiquidacion
} from '../tipos.js';

/** Tamaño de página del historial de liquidaciones (`limite` va de 1 a 100). */
export const LIMITE_LIQUIDACIONES_ADMIN = 20;

/** Tamaño de página del historial propio del conductor (`limite` va de 1 a 100). */
export const LIMITE_MIS_LIQUIDACIONES = 20;

function agregarSiHay(parametros: URLSearchParams, clave: string, valor?: string | null): void {
  const limpio = valor?.trim();
  if (limpio) {
    parametros.set(clave, limpio);
  }
}

/**
 * `GET /admin/tarifas/liquidaciones`: historial completo para operadores y
 * administradores, en orden `desde DESC, creadoEn DESC, id DESC`. Es una
 * lectura: no usa `Idempotency-Key`.
 */
export function listarLiquidacionesAdmin({
  conductorUsuarioId,
  estado,
  desde,
  hasta,
  limite = LIMITE_LIQUIDACIONES_ADMIN,
  cursor
}: FiltrosLiquidaciones & {
  limite?: number;
  cursor?: string | null;
}): Promise<RespuestaLiquidaciones> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'conductorUsuarioId', conductorUsuarioId);
  agregarSiHay(parametros, 'estado', estado);
  agregarSiHay(parametros, 'desde', desde);
  agregarSiHay(parametros, 'hasta', hasta);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<RespuestaLiquidaciones>(`/admin/tarifas/liquidaciones?${parametros.toString()}`);
}

/**
 * `GET /tarifas/me/liquidaciones`: historial del conductor autenticado. El
 * conductor sale del token, así que la petición no lleva id ni filtros: sólo
 * paginación. Es una lectura: no usa `Idempotency-Key`.
 */
export function listarMisLiquidaciones({
  limite = LIMITE_MIS_LIQUIDACIONES,
  cursor
}: {
  limite?: number;
  cursor?: string | null;
} = {}): Promise<RespuestaLiquidaciones> {
  const parametros = new URLSearchParams();
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<RespuestaLiquidaciones>(`/tarifas/me/liquidaciones?${parametros.toString()}`);
}

/**
 * `POST /admin/tarifas/liquidaciones`: liquida las órdenes de viaje capturadas
 * del conductor dentro del período. La respuesta distingue `creada: true`
 * (201) de `creada: false` (200) cuando la clave de negocio ya existía.
 */
export function crearLiquidacion(
  datos: LiquidacionEntrada,
  claveIdempotencia: string
): Promise<RespuestaCrearLiquidacion> {
  return solicitar<RespuestaCrearLiquidacion>('/admin/tarifas/liquidaciones', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

/**
 * `POST /admin/tarifas/liquidaciones/{liquidacionId}/pago`: pago **simulado**.
 * El cuerpo no lleva datos: la liquidación sale de la URL y el actor del token.
 */
export function pagarLiquidacion(
  liquidacionId: string,
  claveIdempotencia: string
): Promise<RespuestaPagoLiquidacion> {
  return solicitar<RespuestaPagoLiquidacion>(
    `/admin/tarifas/liquidaciones/${encodeURIComponent(liquidacionId)}/pago`,
    {
      method: 'POST',
      idempotencyKey: claveIdempotencia
    }
  );
}

/**
 * `GET /tarifas/liquidaciones/{liquidacionId}`: detalle con sus líneas.
 * Operadores y administradores ven cualquiera; el conductor sólo las propias.
 */
export function obtenerLiquidacion(liquidacionId: string): Promise<RespuestaLiquidacionDetalle> {
  return solicitar<RespuestaLiquidacionDetalle>(
    `/tarifas/liquidaciones/${encodeURIComponent(liquidacionId)}`
  );
}
