import { solicitar } from '$lib/api/http.js';
import type { Usuario } from '$lib/api/tipos.js';
import type {
  AltaUsuarioEntrada,
  EstadoCuentaUsuario,
  FiltrosConductoresAdmin,
  FiltrosUsuariosAdmin,
  FiltrosVehiculosAdmin,
  ListaConductoresAdministracion,
  ListaUsuariosAdministracion,
  ListaVehiculosAdministracion,
  PerfilConductor,
  RespuestaRevisionConductor,
  RespuestaRevisionVehiculo,
  RevisionHabilitacionEntrada,
  VehiculoConductor
} from './tipos.js';

/** Tamaño de página del panel de administración (rango permitido: 1..100). */
export const LIMITE_ADMIN = 20;

interface PaginaAdmin {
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
 * `GET /admin/conductores`: sólo lectura, sin `Idempotency-Key`.
 * Ordena por `creadoEn ASC` para atender primero a quien espera revisión.
 */
export function listarConductoresAdmin({
  estadoHabilitacion,
  estadoOperativo,
  limite = LIMITE_ADMIN,
  cursor
}: FiltrosConductoresAdmin & PaginaAdmin): Promise<ListaConductoresAdministracion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'estadoHabilitacion', estadoHabilitacion);
  agregarSiHay(parametros, 'estadoOperativo', estadoOperativo);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<ListaConductoresAdministracion>(`/admin/conductores?${parametros.toString()}`);
}

/**
 * `GET /admin/vehiculos`: sólo lectura, sin `Idempotency-Key`.
 * Un `conductorUsuarioId` inexistente devuelve una página vacía, no `404`.
 */
export function listarVehiculosAdmin({
  estadoHabilitacion,
  conductorUsuarioId,
  limite = LIMITE_ADMIN,
  cursor
}: FiltrosVehiculosAdmin & PaginaAdmin): Promise<ListaVehiculosAdministracion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'estadoHabilitacion', estadoHabilitacion);
  agregarSiHay(parametros, 'conductorUsuarioId', conductorUsuarioId);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<ListaVehiculosAdministracion>(`/admin/vehiculos?${parametros.toString()}`);
}

/**
 * `GET /admin/usuarios`: cuentas para bloqueo, reactivación y auditoría. Sólo lectura,
 * sin `Idempotency-Key`. El orden lo fija el backend: `creadoEn DESC, id DESC`.
 */
export function listarUsuariosAdmin({
  rol,
  estado,
  buscar,
  limite = LIMITE_ADMIN,
  cursor
}: FiltrosUsuariosAdmin & PaginaAdmin): Promise<ListaUsuariosAdministracion> {
  const parametros = new URLSearchParams();
  agregarSiHay(parametros, 'rol', rol);
  agregarSiHay(parametros, 'estado', estado);
  agregarSiHay(parametros, 'buscar', buscar);
  parametros.set('limite', String(limite));
  agregarSiHay(parametros, 'cursor', cursor);

  return solicitar<ListaUsuariosAdministracion>(`/admin/usuarios?${parametros.toString()}`);
}

/**
 * `PATCH /auth/usuarios/{id}/estado`: bloquea o reactiva una cuenta. Bloquear revoca
 * sus tokens en el servidor. No acepta `Idempotency-Key`.
 */
export async function cambiarEstadoUsuario(
  usuarioId: string,
  estado: EstadoCuentaUsuario
): Promise<Usuario> {
  const respuesta = await solicitar<{ usuario: Usuario }>(
    `/auth/usuarios/${encodeURIComponent(usuarioId)}/estado`,
    { method: 'PATCH', cuerpo: { estado } }
  );
  return respuesta.usuario;
}

/**
 * `POST /admin/usuarios`: única vía HTTP para crear cuentas `operador` o
 * `administrador`. Crea un recurso, así que envía `Idempotency-Key`.
 */
export async function crearUsuarioAdmin(
  datos: AltaUsuarioEntrada,
  claveIdempotencia: string
): Promise<Usuario> {
  const respuesta = await solicitar<{ usuario: Usuario }>('/admin/usuarios', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.usuario;
}

/**
 * `PATCH /conductores/{usuarioId}/habilitacion`. Registra la decisión y devuelve
 * el perfil actualizado. `Idempotency-Key` es obligatoria por contrato.
 */
export async function revisarConductor(
  usuarioId: string,
  datos: RevisionHabilitacionEntrada,
  claveIdempotencia: string
): Promise<PerfilConductor> {
  const respuesta = await solicitar<RespuestaRevisionConductor>(
    `/conductores/${encodeURIComponent(usuarioId)}/habilitacion`,
    { method: 'PATCH', cuerpo: datos, idempotencyKey: claveIdempotencia }
  );
  return respuesta.perfil;
}

/**
 * `PATCH /conductores/vehiculos/{vehiculoId}/habilitacion`. Sólo habilita con
 * licencia, seguro y cédula vigentes.
 */
export async function revisarVehiculo(
  vehiculoId: string,
  datos: RevisionHabilitacionEntrada,
  claveIdempotencia: string
): Promise<VehiculoConductor> {
  const respuesta = await solicitar<RespuestaRevisionVehiculo>(
    `/conductores/vehiculos/${encodeURIComponent(vehiculoId)}/habilitacion`,
    { method: 'PATCH', cuerpo: datos, idempotencyKey: claveIdempotencia }
  );
  return respuesta.vehiculo;
}
