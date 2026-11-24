<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, Wallet } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, mensajeDeError } from '../errores.js';
  import { opcionesMisLiquidaciones } from '../queries.js';
  import type { Liquidacion, RespuestaLiquidaciones } from '../tipos.js';
  import TarjetaLiquidacionChofer from './TarjetaLiquidacionChofer.svelte';

  const consulta = createInfiniteQuery(() => opcionesMisLiquidaciones());

  const paginas = $derived(consulta.data?.pages ?? []);
  // El cursor es un desplazamiento: una liquidación nueva puede empujar otra a
  // la página siguiente y duplicarla. Las claves de Svelte no admiten repetidos.
  const liquidaciones = $derived(liquidacionesUnicas(paginas));
  const total = $derived(paginas[0]?.total ?? null);

  function liquidacionesUnicas(paginasCargadas: RespuestaLiquidaciones[]): Liquidacion[] {
    const resultado: Liquidacion[] = [];
    for (const liquidacion of paginasCargadas.flatMap((pagina) => pagina.liquidaciones)) {
      if (!resultado.some((existente) => existente.id === liquidacion.id)) {
        resultado.push(liquidacion);
      }
    }
    return resultado;
  }
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando tus liquidaciones…"
    descripcion="Estamos consultando los períodos liquidados a tu nombre."
  />
{:else if consulta.isError && liquidaciones.length === 0}
  <ErrorState
    titulo="No pudimos cargar tus liquidaciones"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if liquidaciones.length === 0}
  <EmptyState
    titulo="Todavía no tenés liquidaciones"
    descripcion="Cuando un operador liquide un período con tus órdenes de viaje, el neto va a aparecer acá. El pago es simulado; no hay transferencia real."
    icono={Wallet}
  />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {liquidaciones.length} de {total ?? liquidaciones.length} liquidaciones
    </p>

    {#if consulta.isError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <p>No pudimos actualizar el listado. Se muestran los últimos datos disponibles.</p>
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

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Mis liquidaciones">
      {#each liquidaciones as liquidacion (liquidacion.id)}
        <li>
          <TarjetaLiquidacionChofer {liquidacion} />
        </li>
      {/each}
    </ul>

    {#if consulta.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más liquidaciones.</p>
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
