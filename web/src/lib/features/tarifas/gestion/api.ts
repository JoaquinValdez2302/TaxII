import { solicitar } from '$lib/api/http.js';
import type {
  FiltrosOrdenesAdmin,
  ParametrosTarifarios,
  ParametrosTarifariosEntrada,
  ReintegroEntrada,
  RespuestaOrdenesAdministracion,
  RespuestaParametrosTarifarios,
  RespuestaReintegro
} from './tipos.js';

/** Tamaño de página del historial administrativo (`limite` va de 1 a 100). */
export const LIMITE_ORDENES_ADMIN = 20;

function agregarSiHay(parametros: URLSearchParams, clave: string, valor?: string | null): void {
  const limpio = valor?.trim();
  if (limpio) {
    parametros.set(clave, limpio);
  }
}

/** `GET /admin/tarifas/parametros`: versión vigente, sólo rol administrador. */
export async function obtenerParametros(): Promise<ParametrosTarifarios> {
  const respuesta = await solicitar<RespuestaParametrosTarifarios>('/admin/tarifas/parametros');
  return respuesta.parametros;
}

/**
 * `PUT /admin/tarifas/parametros`: cierra la versión vigente y crea la
 * siguiente. La `Idempotency-Key` la genera el llamador una vez por intención y
 * `solicitar()` la conserva en el reintento interno tras un 401.
 */
export async function reemplazarParametros(
  datos: ParametrosTarifariosEntrada,
  claveIdempotencia: string
): Promise<ParametrosTarifarios> {
  const respuesta = await solicitar<RespuestaParametrosTarifarios>('/admin/tarifas/parametros', {
    method: 'PUT',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.parametros;
}

/**
 * `GET /admin/tarifas/ordenes`: historial financiero completo, en orden
 * `creadoEn DESC, id DESC`. Es una lectura: no usa `Idempotency-Key`.
 */
export function listarOrdenesAdmin({
  estado,
  tipo,
  usuarioId,
  viajeId,
  desde,
  hasta,
  limite = LIMITE_ORDENES_ADMIN,
  cursor
}: FiltrosOrdenesAdmin & {
  limite?: number;
  cursor?: string | null;
}): Promise<RespuestaOrdenesAdministracion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'estado', estado);
  agregarSiHay(parametros, 'tipo', tipo);
  agregarSiHay(parametros, 'usuarioId', usuarioId);
  agregarSiHay(parametros, 'viajeId', viajeId);
  agregarSiHay(parametros, 'desde', desde);
  agregarSiHay(parametros, 'hasta', hasta);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<RespuestaOrdenesAdministracion>(
    `/admin/tarifas/ordenes?${parametros.toString()}`
  );
}

/**
 * `POST /admin/tarifas/ordenes/{ordenId}/reintegros`: reintegro total o
 * parcial de una orden capturada. El actor y la orden salen del token y de la
 * URL; el cuerpo sólo lleva importe y motivo.
 */
export function reintegrarOrden(
  ordenId: string,
  datos: ReintegroEntrada,
  claveIdempotencia: string
): Promise<RespuestaReintegro> {
  return solicitar<RespuestaReintegro>(
    `/admin/tarifas/ordenes/${encodeURIComponent(ordenId)}/reintegros`,
    {
      method: 'POST',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
}
