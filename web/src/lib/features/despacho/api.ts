import { solicitar } from '$lib/api/http.js';
import type { components } from '$lib/api/tipos.generated.js';
import type {
  DatosCancelacionSolicitud,
  DatosEstimacion,
  DatosSolicitud,
  RespuestaEstimacion,
  RespuestaSolicitud,
  RespuestaSolicitudUnica,
  SolicitudDespacho
} from './tipos.js';

interface RespuestaSolicitudes {
  solicitudes: SolicitudDespacho[];
}

export function estimarRecorrido(datos: DatosEstimacion): Promise<RespuestaEstimacion> {
  return solicitar<RespuestaEstimacion>('/despacho/estimaciones', {
    method: 'POST',
    cuerpo: datos
  });
}

/**
 * El `Idempotency-Key` se genera una vez por intención en el componente y el
 * cliente HTTP lo conserva en su reintento interno tras un 401.
 */
export function crearSolicitudViaje(
  datos: DatosSolicitud,
  claveIdempotencia: string
): Promise<RespuestaSolicitud> {
  return solicitar<RespuestaSolicitud>('/despacho/solicitudes', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

export async function obtenerSolicitud(solicitudId: string): Promise<SolicitudDespacho> {
  const respuesta = await solicitar<RespuestaSolicitudUnica>(
    `/despacho/solicitudes/${encodeURIComponent(solicitudId)}`
  );
  return respuesta.solicitud;
}

export async function listarMisSolicitudes(): Promise<SolicitudDespacho[]> {
  const respuesta = await solicitar<RespuestaSolicitudes>('/despacho/solicitudes/me');
  return respuesta.solicitudes;
}

export async function cancelarSolicitud(
  solicitudId: string,
  datos: DatosCancelacionSolicitud,
  claveIdempotencia: string
): Promise<SolicitudDespacho> {
  const respuesta = await solicitar<RespuestaSolicitudUnica>(
    `/despacho/solicitudes/${encodeURIComponent(solicitudId)}/cancelacion`,
    {
      method: 'POST',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
  return respuesta.solicitud;
}

export type ViajeActivo = components['schemas']['Viaje'];

interface RespuestaViajeActivo {
  viaje: ViajeActivo | null;
}

export async function obtenerViajeActivo(): Promise<ViajeActivo | null> {
  const respuesta = await solicitar<RespuestaViajeActivo>('/viajes/me/activo');
  return respuesta.viaje;
}
