import { solicitar } from '$lib/api/http.js';
import type {
  DatosCancelacionViaje,
  DatosFinalizacionViaje,
  DatosInicioViaje,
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

/** El conductor asignado declara que llegó al punto de retiro. */
export function declararArribo(
  viajeId: string,
  claveIdempotencia: string
): Promise<RespuestaViaje> {
  return solicitar<RespuestaViaje>(`/viajes/${encodeURIComponent(viajeId)}/arribo`, {
    method: 'POST',
    cuerpo: {},
    idempotencyKey: claveIdempotencia
  });
}

/** Inicia el viaje con el código de 6 dígitos que emitió el pasajero. */
export function iniciarViaje(
  viajeId: string,
  datos: DatosInicioViaje,
  claveIdempotencia: string
): Promise<RespuestaViaje> {
  return solicitar<RespuestaViaje>(`/viajes/${encodeURIComponent(viajeId)}/inicio`, {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

/** Finaliza el viaje con el recorrido real informado por el conductor. */
export function finalizarViaje(
  viajeId: string,
  datos: DatosFinalizacionViaje,
  claveIdempotencia: string
): Promise<RespuestaViaje> {
  return solicitar<RespuestaViaje>(`/viajes/${encodeURIComponent(viajeId)}/finalizacion`, {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

/** Cancela antes de iniciar; la solicitud vuelve al despacho cuando corresponde. */
export function cancelarViajeConductor(
  viajeId: string,
  datos: DatosCancelacionViaje,
  claveIdempotencia: string
): Promise<RespuestaCancelacionViaje> {
  return solicitar<RespuestaCancelacionViaje>(
    `/viajes/${encodeURIComponent(viajeId)}/cancelacion-conductor`,
    {
      method: 'POST',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
}

/**
 * Cancelación de operación: admite los tres estados activos, incluso `en_curso`, no genera
 * cargo y cierra la solicitud en vez de reabrirla.
 */
export function cancelarViajeOperador(
  viajeId: string,
  datos: DatosCancelacionViaje,
  claveIdempotencia: string
): Promise<RespuestaCancelacionViaje> {
  return solicitar<RespuestaCancelacionViaje>(
    `/viajes/${encodeURIComponent(viajeId)}/cancelacion-operador`,
    {
      method: 'POST',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
}
