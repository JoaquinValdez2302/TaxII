import { solicitar } from '$lib/api/http.js';
import type { Usuario } from '$lib/api/tipos.js';
import type { operations } from '$lib/api/tipos.generated.js';

export type RespuestaPerfil =
  operations['obtenerPerfil']['responses'][200]['content']['application/json'];

/** Consulta el perfil propio en `GET /auth/me`. */
export async function obtenerIdentidad(): Promise<Usuario> {
  const respuesta = await solicitar<RespuestaPerfil>('/auth/me');
  return respuesta.usuario;
}
