import { solicitar } from '$lib/api/http.js';
import type { DatosPosicion, Posicion, RespuestaPosicion } from './tipos.js';

export async function obtenerPosicionVigente(): Promise<Posicion> {
  const respuesta = await solicitar<RespuestaPosicion>('/ubicaciones/conductores/me');
  return respuesta.posicion;
}

export async function registrarPosicion(datos: DatosPosicion): Promise<Posicion> {
  const respuesta = await solicitar<RespuestaPosicion>('/ubicaciones/conductores/me', {
    method: 'PUT',
    cuerpo: datos
  });
  return respuesta.posicion;
}
