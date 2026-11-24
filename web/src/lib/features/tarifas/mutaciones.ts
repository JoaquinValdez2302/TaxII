import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import {
  actualizarMetodoPago,
  eliminarMetodoPago,
  pagarOrden,
  registrarMetodoPago
} from './api.js';
import { esOrdenNoPagable, esPagoNoCapturado, esPagoRechazado } from './errores.js';
import { CLAVE_METODOS_PAGO, CLAVE_ORDENES_VIAJE, CLAVE_PAGOS } from './queries.js';
import type {
  DatosActualizarMetodoPago,
  DatosRegistrarMetodoPago,
  MetodoPago,
  OrdenCobro,
  RespuestaOrdenesViaje
} from './tipos.js';

interface VariablesCrearMetodo {
  datos: DatosRegistrarMetodoPago;
  claveIdempotencia: string;
}

interface VariablesActualizarMetodo {
  id: string;
  datos: DatosActualizarMetodoPago;
}

interface VariablesPagarOrden {
  viajeId: string;
  ordenId: string;
  metodoPagoId?: string;
  claveIdempotencia: string;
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

function reemplazarOrden(
  actual: RespuestaOrdenesViaje | undefined,
  orden: OrdenCobro
): RespuestaOrdenesViaje | undefined {
  if (!actual) {
    return actual;
  }
  return {
    ...actual,
    ordenes: actual.ordenes.map((existente) => (existente.id === orden.id ? orden : existente))
  };
}

/**
 * Paga o reintenta una orden pendiente. La respuesta actualiza la tarjeta del
 * viaje al instante y luego se refrescan las órdenes del viaje y el historial
 * de pagos. Un 402, un 502 o un 409 de orden no pagable también cambian el
 * estado o el motivo en el backend, así que se refresca la consulta aunque la
 * mutación haya fallado.
 */
export function usarMutacionPagarOrden() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ ordenId, metodoPagoId, claveIdempotencia }: VariablesPagarOrden) =>
      pagarOrden(ordenId, metodoPagoId, claveIdempotencia),
    onSuccess: (orden, { viajeId }) => {
      cliente.setQueryData<RespuestaOrdenesViaje>(CLAVE_ORDENES_VIAJE(viajeId), (actual) =>
        reemplazarOrden(actual, orden)
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_ORDENES_VIAJE(viajeId) });
      void cliente.invalidateQueries({ queryKey: CLAVE_PAGOS });
    },
    onError: (error, { viajeId }) => {
      if (esPagoRechazado(error) || esPagoNoCapturado(error) || esOrdenNoPagable(error)) {
        void cliente.invalidateQueries({ queryKey: CLAVE_ORDENES_VIAJE(viajeId) });
        void cliente.invalidateQueries({ queryKey: CLAVE_PAGOS });
      }
    }
  }));
}
