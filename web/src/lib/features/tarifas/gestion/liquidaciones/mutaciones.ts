import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import type { QueryClient } from '@tanstack/svelte-query';
import { crearLiquidacion, pagarLiquidacion } from './api.js';
import { CLAVE_LIQUIDACION, CLAVE_LIQUIDACIONES_ADMIN } from './queries.js';
import type {
  Liquidacion,
  LiquidacionEntrada,
  RespuestaLiquidacionDetalle,
  RespuestaLiquidaciones
} from '../tipos.js';

interface VariablesCrear {
  datos: LiquidacionEntrada;
  claveIdempotencia: string;
}

interface VariablesPago {
  liquidacionId: string;
  claveIdempotencia: string;
}

/** Forma con la que TanStack guarda una consulta infinita en caché. */
interface PaginasLiquidaciones {
  pages: RespuestaLiquidaciones[];
  pageParams: unknown[];
}

/**
 * Refleja la liquidación actualizada en todas las páginas ya cargadas. Las
 * filas que no existen todavía no se insertan: la invalidación posterior
 * trae el orden real (`desde DESC, creadoEn DESC, id DESC`) desde el servidor.
 */
function actualizarPaginas(cliente: QueryClient, liquidacion: Liquidacion): void {
  const consultas = cliente.getQueryCache().findAll({ queryKey: CLAVE_LIQUIDACIONES_ADMIN });
  for (const consulta of consultas) {
    cliente.setQueryData<PaginasLiquidaciones>(consulta.queryKey, (actuales) => {
      if (!actuales) {
        return actuales;
      }
      let cambio = false;
      const pages = actuales.pages.map((pagina) => {
        let paginaCambio = false;
        const liquidaciones = pagina.liquidaciones.map((existente) => {
          if (existente.id !== liquidacion.id) {
            return existente;
          }
          paginaCambio = true;
          return liquidacion;
        });
        if (!paginaCambio) {
          return pagina;
        }
        cambio = true;
        return { ...pagina, liquidaciones };
      });
      return cambio ? { ...actuales, pages } : actuales;
    });
  }
}

/**
 * El detalle se actualiza sólo si ya estaba en caché, para no crear una entrada
 * con `ordenes` ausente que después parezca una liquidación sin líneas.
 */
function actualizarDetalle(cliente: QueryClient, liquidacion: Liquidacion): void {
  cliente.setQueryData<RespuestaLiquidacionDetalle>(CLAVE_LIQUIDACION(liquidacion.id), (actual) =>
    actual ? { ...actual, liquidacion } : actual
  );
}

/**
 * El alta devuelve la liquidación con sus líneas. Se guarda el detalle para que
 * «Ver líneas» no haga otra petición y se refresca el historial: el servidor es
 * la autoridad sobre el orden y sobre lo que el filtro actual incluye.
 */
export function usarMutacionCrearLiquidacion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesCrear) =>
      crearLiquidacion(datos, claveIdempotencia),
    onSuccess: ({ liquidacion, ordenes }) => {
      cliente.setQueryData<RespuestaLiquidacionDetalle>(CLAVE_LIQUIDACION(liquidacion.id), {
        liquidacion,
        ordenes
      });
      actualizarPaginas(cliente, liquidacion);
      void cliente.invalidateQueries({ queryKey: CLAVE_LIQUIDACIONES_ADMIN });
    }
  }));
}

/** El pago simulado devuelve la liquidación ya `liquidada` con su referencia. */
export function usarMutacionPagarLiquidacion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ liquidacionId, claveIdempotencia }: VariablesPago) =>
      pagarLiquidacion(liquidacionId, claveIdempotencia),
    onSuccess: ({ liquidacion }) => {
      actualizarDetalle(cliente, liquidacion);
      actualizarPaginas(cliente, liquidacion);
      void cliente.invalidateQueries({ queryKey: CLAVE_LIQUIDACIONES_ADMIN });
    }
  }));
}
