import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { actualizarMetodoPago, eliminarMetodoPago, registrarMetodoPago } from './api.js';
import { CLAVE_METODOS_PAGO } from './queries.js';
import type { DatosActualizarMetodoPago, DatosRegistrarMetodoPago, MetodoPago } from './tipos.js';

interface VariablesCrearMetodo {
  datos: DatosRegistrarMetodoPago;
  claveIdempotencia: string;
}

interface VariablesActualizarMetodo {
  id: string;
  datos: DatosActualizarMetodoPago;
}

function actualizarLista(
  actuales: MetodoPago[] | undefined,
  transformar: (metodos: MetodoPago[]) => MetodoPago[]
): MetodoPago[] {
  return transformar(actuales ?? []);
}

export function usarMutacionCrearMetodoPago() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesCrearMetodo) =>
      registrarMetodoPago(datos, claveIdempotencia),
    onSuccess: (metodo) => {
      // El backend ordena `creadoEn DESC, id DESC`: el alta queda primera.
      cliente.setQueryData<MetodoPago[]>(CLAVE_METODOS_PAGO, (actuales) =>
        actualizarLista(actuales, (metodos) => [metodo, ...metodos])
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_METODOS_PAGO });
    }
  }));
}

export function usarMutacionActualizarMetodoPago() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ id, datos }: VariablesActualizarMetodo) => actualizarMetodoPago(id, datos),
    onSuccess: (metodo) => {
      // Marcar uno como predeterminado desmarca el anterior en la misma transacción.
      cliente.setQueryData<MetodoPago[]>(CLAVE_METODOS_PAGO, (actuales) =>
        actualizarLista(actuales, (metodos) =>
          metodos.map((actual) => {
            if (actual.id === metodo.id) {
              return metodo;
            }
            if (metodo.predeterminado && actual.predeterminado) {
              return { ...actual, predeterminado: false };
            }
            return actual;
          })
        )
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_METODOS_PAGO });
    }
  }));
}

export function usarMutacionEliminarMetodoPago() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: (metodoId: string) => eliminarMetodoPago(metodoId),
    onSuccess: (_resultado, metodoId) => {
      cliente.setQueryData<MetodoPago[]>(CLAVE_METODOS_PAGO, (actuales) =>
        actualizarLista(actuales, (metodos) => metodos.filter((actual) => actual.id !== metodoId))
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_METODOS_PAGO });
    }
  }));
}
