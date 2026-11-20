import { solicitar } from '$lib/api/http.js';
import type {
  DatosCancelacionViaje,
  RespuestaCancelacionViaje,
  RespuestaCodigoVerificacion,
  RespuestaCrearViaje,
  Viaje
} from './tipos.js';

interface RespuestaViaje {
  viaje: Viaje;
}

interface RespuestaViajeActivo {
  viaje: Viaje | null;
}

export async function obtenerViaje(viajeId: string): Promise<Viaje> {
  const respuesta = await solicitar<RespuestaViaje>(`/viajes/${encodeURIComponent(viajeId)}`);
  return respuesta.viaje;
}

export async function obtenerViajeActivo(): Promise<Viaje | null> {
  const respuesta = await solicitar<RespuestaViajeActivo>('/viajes/me/activo');
  return respuesta.viaje;
}

export function crearViaje(
  solicitudId: string,
  claveIdempotencia: string
): Promise<RespuestaCrearViaje> {
  return solicitar<RespuestaCrearViaje>('/viajes', {
    method: 'POST',
    cuerpo: { solicitudId },
    idempotencyKey: claveIdempotencia
  });
}

export function emitirCodigoVerificacion(
  viajeId: string,
  claveIdempotencia: string
): Promise<RespuestaCodigoVerificacion> {
  return solicitar<RespuestaCodigoVerificacion>(
    `/viajes/${encodeURIComponent(viajeId)}/codigo-verificacion`,
    {
      method: 'POST',
      cuerpo: {},
      idempotencyKey: claveIdempotencia
    }
  );
}

export function cancelarViajeCliente(
  viajeId: string,
  datos: DatosCancelacionViaje,
  claveIdempotencia: string
): Promise<RespuestaCancelacionViaje> {
  return solicitar<RespuestaCancelacionViaje>(
    `/viajes/${encodeURIComponent(viajeId)}/cancelacion-cliente`,
    {
      method: 'POST',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
}
