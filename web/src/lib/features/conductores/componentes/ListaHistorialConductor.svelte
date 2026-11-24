<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { Clock, LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, esConductorNoEncontrado, mensajeDeError } from '../errores.js';
  import { opcionesHistorialConductor } from '../queries.js';
  import type { HistorialViajesConductor, ViajeHistorial } from '../tipos.js';
  import TarjetaViajeHistorial from './TarjetaViajeHistorial.svelte';

  const consulta = createInfiniteQuery(() => opcionesHistorialConductor());

  const paginas = $derived(consulta.data?.pages ?? []);
  // El cursor es un desplazamiento: un viaje nuevo puede empujar otro a la
  // página siguiente y duplicarlo. Las claves de Svelte no admiten repetidos.
  const viajes = $derived(viajesUnicos(paginas));
  const sinPerfil = $derived(consulta.isError && esConductorNoEncontrado(consulta.error));

  function viajesUnicos(paginasCargadas: HistorialViajesConductor[]): ViajeHistorial[] {
    const resultado: ViajeHistorial[] = [];
    for (const viaje of paginasCargadas.flatMap((pagina) => pagina.viajes)) {
      if (!resultado.some((existente) => existente.id === viaje.id)) {
        resultado.push(viaje);
      }
    }
    return resultado;
  }
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando tu historial…"
    descripcion="Estamos buscando los viajes que realizaste como chofer."
  />
{:else if sinPerfil}
  <EmptyState
    titulo="Necesitás tu perfil de conductor"
    descripcion="Creá tu perfil para consultar los viajes que realizaste como chofer."
    icono={Clock}
  >
    <a
      href="/chofer/perfil"
      class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Crear perfil
    </a>
  </EmptyState>
{:else if consulta.isError && viajes.length === 0}
  <ErrorState
    titulo="No pudimos cargar tu historial de viajes"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if viajes.length === 0}
  <EmptyState
    titulo="Todavía no tenés viajes como chofer"
    descripcion="Cuando completes o canceles un viaje asignado, va a aparecer acá con su recorrido y sus fechas."
    icono={Clock}
  />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {viajes.length}
      {viajes.length === 1 ? 'viaje' : 'viajes'}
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

    <ul class="space-y-4" aria-label="Historial de viajes del chofer">
      {#each viajes as viaje (viaje.id)}
        <li>
          <TarjetaViajeHistorial {viaje} />
        </li>
      {/each}
    </ul>

    {#if consulta.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más viajes.</p>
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
