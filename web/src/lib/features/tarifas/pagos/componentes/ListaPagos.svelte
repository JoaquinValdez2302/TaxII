<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, ReceiptText } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { TAMANO_PAGINA_PAGOS } from '../../constantes.js';
  import { detalleDeError, mensajeDeError } from '../../errores.js';
  import { opcionesHistorialPagos } from '../../queries.js';
  import type { FiltrosHistorialPagos, RespuestaPagosPasajero } from '../../tipos.js';
  import TarjetaPago from './TarjetaPago.svelte';

  type Props = {
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { habilitada }: Props = $props();

  const FILTROS: FiltrosHistorialPagos = { limite: TAMANO_PAGINA_PAGOS };

  const consulta = createInfiniteQuery(() => ({
    ...opcionesHistorialPagos(FILTROS),
    enabled: habilitada
  }));

  const paginas = $derived(consulta.data?.pages ?? []);
  // El cursor es un desplazamiento: una orden nueva puede empujar otra a la
  // página siguiente y duplicarla. Las claves de Svelte no admiten repetidos.
  const ordenes = $derived(ordenesUnicas(paginas));
  const total = $derived(paginas[0]?.total ?? null);

  function ordenesUnicas(listado: RespuestaPagosPasajero[]): RespuestaPagosPasajero['ordenes'] {
    const resultado: RespuestaPagosPasajero['ordenes'] = [];
    for (const orden of listado.flatMap((pagina) => pagina.ordenes)) {
      if (resultado.some((otra) => otra.id === orden.id)) {
        continue;
      }
      resultado.push(orden);
    }
    return resultado;
  }
</script>

{#if consulta.isPending}
  <LoadingState mensaje="Cargando pagos…" descripcion="Estamos buscando tus órdenes de cobro." />
{:else if consulta.isError && ordenes.length === 0}
  <ErrorState
    titulo="No pudimos cargar tus pagos"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if ordenes.length === 0}
  <EmptyState
    titulo="Todavía no tenés pagos"
    descripcion="Cuando se cobre un viaje o un cargo por cancelación, va a aparecer acá con su estado."
    icono={ReceiptText}
  />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {ordenes.length} de {total ?? ordenes.length} pagos
    </p>

    {#if consulta.isError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <p>No pudimos actualizar el historial. Se muestran los últimos datos disponibles.</p>
        <Button
          variant="outline"
          size="sm"
          onclick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
        >
          Reintentar actualización
        </Button>
      </div>
    {/if}

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Pagos del pasajero">
      {#each ordenes as orden (orden.id)}
        <li>
          <TarjetaPago {orden} />
        </li>
      {/each}
    </ul>

    {#if consulta.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más pagos.</p>
        <Button
          variant="outline"
          size="sm"
          onclick={() => void consulta.fetchNextPage()}
          disabled={consulta.isFetchingNextPage}
        >
          Reintentar
        </Button>
      </div>
    {/if}

    {#if consulta.hasNextPage}
      <div class="flex justify-center">
        <Button
          variant="outline"
          onclick={() => void consulta.fetchNextPage()}
          disabled={consulta.isFetchingNextPage}
          aria-busy={consulta.isFetchingNextPage}
        >
          {#if consulta.isFetchingNextPage}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Cargando más…
          {:else}
            Cargar más
          {/if}
        </Button>
      </div>
    {/if}
  </div>
{/if}
