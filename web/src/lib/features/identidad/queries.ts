import { queryOptions } from '@tanstack/svelte-query';
import { esErrorApi } from '$lib/api/errores.js';
import type { Usuario } from '$lib/api/tipos.js';
import { actualizarUsuario } from '$lib/auth/sesion.svelte.js';
import { obtenerIdentidad } from './api.js';

export const CLAVE_IDENTIDAD = ['identidad'] as const;
export const CLAVE_IDENTIDAD_ME = [...CLAVE_IDENTIDAD, 'me'] as const;

/**
 * Verifica la identidad contra el backend y reconcilia el usuario de la
 * sesión local con la respuesta autoritativa de `GET /auth/me`.
 */
export async function verificarIdentidad(): Promise<Usuario> {
  const usuario = await obtenerIdentidad();
  actualizarUsuario(usuario);
  return usuario;
}

export function opcionesIdentidad() {
  return queryOptions({
    queryKey: CLAVE_IDENTIDAD_ME,
    queryFn: verificarIdentidad,
    staleTime: 60_000,
    retry: (intentos, error) => {
      // Los errores HTTP ya vienen normalizados: reintentar sólo fallas de red.
      if (esErrorApi(error)) {
        return false;
      }
      return intentos < 1;
    }
  });
}
