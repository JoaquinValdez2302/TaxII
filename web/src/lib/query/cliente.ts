import { QueryClient } from '@tanstack/svelte-query';

/** Cliente compartido de TanStack Query. */
export function crearClienteConsultas(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false
      },
      mutations: {
        retry: 0
      }
    }
  });
}

/**
 * Singleton usado por la aplicación y por el módulo de sesión para vaciar la
 * caché al cerrar sesión. Vive fuera de `sesion.svelte.ts` para no crear ciclos.
 */
export const clienteConsultas = crearClienteConsultas();
