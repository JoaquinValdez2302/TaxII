import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { registrarPosicion } from './api.js';
import { CLAVE_POSICION_ACTUAL } from './queries.js';
import type { DatosPosicion, Posicion } from './tipos.js';

export function usarMutacionRegistrarPosicion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: (datos: DatosPosicion) => registrarPosicion(datos),
    onSuccess: (posicion: Posicion) => {
      cliente.setQueryData(CLAVE_POSICION_ACTUAL, posicion);
    }
  }));
}
