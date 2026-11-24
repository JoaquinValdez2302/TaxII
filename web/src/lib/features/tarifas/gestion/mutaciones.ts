import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import type { QueryClient } from '@tanstack/svelte-query';
import { CLAVE_ORDENES_VIAJE, CLAVE_PAGOS } from '../queries.js';
import { reintegrarOrden, reemplazarParametros } from './api.js';
import { CLAVE_ORDENES_ADMIN, CLAVE_PARAMETROS_ADMIN } from './queries.js';
import type {
  OrdenCobro,
  ParametrosTarifariosEntrada,
  ReintegroEntrada,
  RespuestaOrdenesAdministracion
} from './tipos.js';

interface VariablesParametros {
  datos: ParametrosTarifariosEntrada;
  claveIdempotencia: string;
}

interface VariablesReintegro {
  ordenId: string;
  datos: ReintegroEntrada;
  claveIdempotencia: string;
}

/** Forma con la que TanStack guarda una consulta infinita en caché. */
interface PaginasOrdenes {
  pages: RespuestaOrdenesAdministracion[];
  pageParams: unknown[];
}

/**
 * La respuesta del PUT ya es la versión nueva y autoritativa: se escribe en la
 * caché para que la tarjeta y el formulario se actualicen sin otro viaje al
 * servidor.
 */
export function usarMutacionReemplazarParametros() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesParametros) =>
      reemplazarParametros(datos, claveIdempotencia),
    onSuccess: (parametros) => {
      cliente.setQueryData(CLAVE_PARAMETROS_ADMIN, parametros);
    }
  }));
}

/**
 * Refleja la orden actualizada en todas las páginas ya cargadas para que la
 * tarjeta cambie antes del refetch. Luego se invalidan el historial propio del
 * pasajero y las órdenes del viaje, que también muestran el acumulado.
 */
function actualizarPaginas(cliente: QueryClient, orden: OrdenCobro): void {
  const consultas = cliente.getQueryCache().findAll({ queryKey: CLAVE_ORDENES_ADMIN });
  for (const consulta of consultas) {
    cliente.setQueryData<PaginasOrdenes>(consulta.queryKey, (actuales) => {
      if (!actuales) {
        return actuales;
      }
      return {
        ...actuales,
        pages: actuales.pages.map((pagina) => ({
          ...pagina,
          ordenes: pagina.ordenes.map((existente) =>
            existente.id === orden.id ? orden : existente
          )
        }))
      };
    });
  }
}

export function usarMutacionReintegrarOrden() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ ordenId, datos, claveIdempotencia }: VariablesReintegro) =>
      reintegrarOrden(ordenId, datos, claveIdempotencia),
    onSuccess: ({ orden }) => {
      actualizarPaginas(cliente, orden);
      void cliente.invalidateQueries({ queryKey: CLAVE_ORDENES_ADMIN });
      void cliente.invalidateQueries({ queryKey: CLAVE_PAGOS });
      if (orden.viajeId) {
        void cliente.invalidateQueries({ queryKey: CLAVE_ORDENES_VIAJE(orden.viajeId) });
      }
    }
  }));
}
