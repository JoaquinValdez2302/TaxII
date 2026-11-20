import type {
  CalificacionConductor,
  DatosCalificacionCrear,
  DatosDireccionActualizar,
  DatosDireccionCrear,
  DatosPerfilCliente,
  DatosPreferenciasActualizar,
  DireccionFrecuente,
  EstadoCuentaCliente,
  HistorialViajesRespuesta,
  PreferenciasCliente,
  RespuestaPerfilCliente
} from './tipos.js';
import { solicitar, solicitarSinContenido } from '$lib/api/http.js';

interface RespuestaDireccion {
  direccion: DireccionFrecuente;
}

interface RespuestaDirecciones {
  direcciones: DireccionFrecuente[];
}

interface RespuestaPreferencias {
  preferencias: PreferenciasCliente;
}

export function obtenerPerfilCliente(): Promise<RespuestaPerfilCliente> {
  return solicitar<RespuestaPerfilCliente>('/clientes/me');
}

/**
 * El `Idempotency-Key` lo genera el llamador una vez por intención; el cliente
 * HTTP lo conserva en el reintento interno tras un 401.
 */
export function guardarPerfilCliente(
  datos: DatosPerfilCliente,
  claveIdempotencia: string
): Promise<RespuestaPerfilCliente> {
  return solicitar<RespuestaPerfilCliente>('/clientes/me', {
    method: 'PUT',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

export function obtenerEstadoCuentaCliente(): Promise<EstadoCuentaCliente> {
  return solicitar<EstadoCuentaCliente>('/clientes/me/estado-cuenta');
}

export async function listarDireccionesFrecuentes(): Promise<DireccionFrecuente[]> {
  const respuesta = await solicitar<RespuestaDirecciones>('/clientes/me/direcciones');
  return respuesta.direcciones;
}

export async function crearDireccionFrecuente(
  datos: DatosDireccionCrear,
  claveIdempotencia: string
): Promise<DireccionFrecuente> {
  const respuesta = await solicitar<RespuestaDireccion>('/clientes/me/direcciones', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.direccion;
}

export async function actualizarDireccionFrecuente(
  direccionId: string,
  datos: DatosDireccionActualizar
): Promise<DireccionFrecuente> {
  const respuesta = await solicitar<RespuestaDireccion>(
    `/clientes/me/direcciones/${encodeURIComponent(direccionId)}`,
    {
      method: 'PATCH',
      cuerpo: datos
    }
  );
  return respuesta.direccion;
}

export async function eliminarDireccionFrecuente(direccionId: string): Promise<void> {
  await solicitarSinContenido(`/clientes/me/direcciones/${encodeURIComponent(direccionId)}`, {
    method: 'DELETE'
  });
}

export async function obtenerPreferenciasCliente(): Promise<PreferenciasCliente> {
  const respuesta = await solicitar<RespuestaPreferencias>('/clientes/me/preferencias');
  return respuesta.preferencias;
}

export async function actualizarPreferenciasCliente(
  datos: DatosPreferenciasActualizar
): Promise<PreferenciasCliente> {
  const respuesta = await solicitar<RespuestaPreferencias>('/clientes/me/preferencias', {
    method: 'PUT',
    cuerpo: datos
  });
  return respuesta.preferencias;
}

interface RespuestaCalificacion {
  calificacion: CalificacionConductor;
}

interface RespuestaCalificaciones {
  calificaciones: CalificacionConductor[];
}

export async function listarHistorialViajes({
  limite = 20,
  cursor
}: { limite?: number; cursor?: string | null } = {}): Promise<HistorialViajesRespuesta> {
  const parametros = new URLSearchParams({ limite: String(limite) });
  if (cursor !== undefined && cursor !== null) {
    parametros.set('cursor', cursor);
  }
  return solicitar<HistorialViajesRespuesta>(`/clientes/me/viajes?${parametros.toString()}`);
}

export async function listarCalificacionesCliente(limite = 50): Promise<CalificacionConductor[]> {
  const parametros = new URLSearchParams({ limite: String(limite) });
  const respuesta = await solicitar<RespuestaCalificaciones>(
    `/clientes/me/calificaciones?${parametros.toString()}`
  );
  return respuesta.calificaciones;
}

export async function calificarConductor(
  datos: DatosCalificacionCrear,
  claveIdempotencia: string
): Promise<CalificacionConductor> {
  const respuesta = await solicitar<RespuestaCalificacion>('/clientes/me/calificaciones', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.calificacion;
}
