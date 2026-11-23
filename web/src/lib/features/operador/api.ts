import { solicitar } from '$lib/api/http.js';
import type {
  FiltrosSolicitudesOperacion,
  FiltrosViajesOperacion,
  ListaSolicitudesOperacion,
  ListaViajesOperacion
} from './tipos.js';

/** Tamaño de página por defecto del panel de operación (rango permitido: 1..100). */
export const LIMITE_OPERACION = 20;

interface PaginaOperacion {
  limite?: number;
  cursor?: string | null;
}

function agregarSiHay(parametros: URLSearchParams, clave: string, valor?: string | null): void {
  const limpio = valor?.trim();
  if (limpio) {
    parametros.set(clave, limpio);
  }
}

/**
 * `GET /operador/viajes`: sólo lectura, sin `Idempotency-Key`.
 * Ordena por `creadoEn DESC` y pagina con `siguienteCursor`.
 */
export function listarViajesOperacion({
  estado,
  conductorUsuarioId,
  clienteUsuarioId,
  limite = LIMITE_OPERACION,
  cursor
}: FiltrosViajesOperacion & PaginaOperacion): Promise<ListaViajesOperacion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'estado', estado);
  agregarSiHay(parametros, 'conductorUsuarioId', conductorUsuarioId);
  agregarSiHay(parametros, 'clienteUsuarioId', clienteUsuarioId);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<ListaViajesOperacion>(`/operador/viajes?${parametros.toString()}`);
}

/**
 * `GET /operador/solicitudes`: sólo lectura, sin `Idempotency-Key`.
 * Ordena por `creadoEn ASC` para atender primero las búsquedas más antiguas.
 */
export function listarSolicitudesOperacion({
  estado,
  clienteUsuarioId,
  limite = LIMITE_OPERACION,
  cursor
}: FiltrosSolicitudesOperacion & PaginaOperacion): Promise<ListaSolicitudesOperacion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'estado', estado);
  agregarSiHay(parametros, 'clienteUsuarioId', clienteUsuarioId);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<ListaSolicitudesOperacion>(`/operador/solicitudes?${parametros.toString()}`);
}
