import { solicitar } from '$lib/api/http.js';
import type { Usuario } from '$lib/api/tipos.js';
import type { operations } from '$lib/api/tipos.generated.js';

export type RespuestaPerfil =
  operations['obtenerPerfil']['responses'][200]['content']['application/json'];
export type DatosRegistro =
  operations['registrarUsuario']['requestBody']['content']['application/json'];
export type RespuestaRegistro =
  operations['registrarUsuario']['responses'][201]['content']['application/json'];

/** Consulta el perfil propio en `GET /auth/me`. */
export async function obtenerIdentidad(): Promise<Usuario> {
  const respuesta = await solicitar<RespuestaPerfil>('/auth/me');
  return respuesta.usuario;
}

/**
 * Alta pública de una cuenta (`POST /auth/registro`). Es idempotente: la clave
 * la crea el formulario una vez por intención y se reutiliza en los reintentos.
 */
export async function registrarUsuario(
  datos: DatosRegistro,
  claveIdempotencia: string
): Promise<Usuario> {
  const respuesta = await solicitar<RespuestaRegistro>('/auth/registro', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia,
    permitirRefresco: false
  });
  return respuesta.usuario;
}
