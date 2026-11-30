import { solicitar } from '$lib/api/http.js';
import type {
  ConteoCercanos,
  DatosPosicion,
  FiltrosConteoCercanos,
  Posicion,
  RespuestaPosicion
} from './tipos.js';

export async function obtenerPosicionVigente(): Promise<Posicion> {
  const respuesta = await solicitar<RespuestaPosicion>('/ubicaciones/conductores/me');
  return respuesta.posicion;
}

/**
 * Cuántos conductores hay cerca de un punto. Lo llama la pantalla de pedido mientras el
 * pasajero mueve el pin del origen, así que el `signal` importa: una consulta que quedó
 * vieja se cancela en vez de llegar tarde y pisar el número de la posición nueva.
 */
export function contarConductoresCercanos(
  filtros: FiltrosConteoCercanos,
  opciones: { signal?: AbortSignal } = {}
): Promise<ConteoCercanos> {
  const parametros = new URLSearchParams({
    latitud: String(filtros.latitud),
    longitud: String(filtros.longitud)
  });
  if (filtros.tipoVehiculo) {
    parametros.set('tipoVehiculo', filtros.tipoVehiculo);
  }
  if (filtros.plazas !== undefined) {
    parametros.set('plazas', String(filtros.plazas));
  }
  if (filtros.accesible) {
    parametros.set('accesible', 'true');
  }
  return solicitar<ConteoCercanos>(`/ubicaciones/cercanos/conteo?${parametros.toString()}`, {
    signal: opciones.signal
  });
}

export async function registrarPosicion(datos: DatosPosicion): Promise<Posicion> {
  const respuesta = await solicitar<RespuestaPosicion>('/ubicaciones/conductores/me', {
    method: 'PUT',
    cuerpo: datos
  });
  return respuesta.posicion;
}
