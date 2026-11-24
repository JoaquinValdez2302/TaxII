import { solicitar } from '$lib/api/http.js';
import type {
  CotizacionIncorporacion,
  DatosCancelacionViaje,
  DatosFinalizacionViaje,
  DatosInicioViaje,
  IncorporacionEntrada,
  PasajeroViaje,
  RespuestaCancelacionViaje,
  RespuestaCodigoVerificacion,
  RespuestaCotizacionIncorporacion,
  RespuestaCrearViaje,
  RespuestaPasajeroViaje,
  RespuestaPasajerosViaje,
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

/** VC-1 y VC-2: desvío, demora y precio antes de confirmar. No crea recursos. */
export async function cotizarIncorporacion(
  viajeId: string,
  datos: IncorporacionEntrada
): Promise<CotizacionIncorporacion> {
  const respuesta = await solicitar<RespuestaCotizacionIncorporacion>(
    `/viajes/${encodeURIComponent(viajeId)}/pasajeros/cotizacion`,
    { method: 'POST', cuerpo: datos }
  );
  return respuesta.cotizacion;
}

/**
 * VC-4: incorpora al acompañante. La clave se genera una vez por intención y `solicitar()`
 * la conserva en su reintento interno tras un 401.
 */
export async function incorporarPasajero(
  viajeId: string,
  datos: IncorporacionEntrada,
  claveIdempotencia: string
): Promise<PasajeroViaje> {
  const respuesta = await solicitar<RespuestaPasajeroViaje>(
    `/viajes/${encodeURIComponent(viajeId)}/pasajeros`,
    { method: 'POST', cuerpo: datos, idempotencyKey: claveIdempotencia }
  );
  return respuesta.pasajero;
}

/** VC-7: principal y acompañantes; también disponible para la operación. */
export function listarPasajerosViaje(viajeId: string): Promise<RespuestaPasajerosViaje> {
  return solicitar<RespuestaPasajerosViaje>(`/viajes/${encodeURIComponent(viajeId)}/pasajeros`);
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
