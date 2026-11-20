<script lang="ts">
  import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, mensajeDeError } from '$lib/features/clientes/errores.js';
  import {
    opcionesCalificacionesCliente,
    opcionesHistorialViajes
  } from '$lib/features/clientes/queries.js';
  import type { CalificacionConductor } from '$lib/features/clientes/tipos.js';
  import RatingForm from '$lib/features/clientes/componentes/RatingForm.svelte';
  import TripCard from '$lib/features/clientes/componentes/TripCard.svelte';

  const historial = createInfiniteQuery(() => opcionesHistorialViajes());
  const calificaciones = createQuery(() => opcionesCalificacionesCliente());

  let viajeCalificando = $state<string | null>(null);
  let mensajeExito = $state('');

  // El resultado de createQuery no se propaga de forma fiable a un $derived en este caso;
  // sincronizamos con $state para que la lista de calificaciones actualice las tarjetas.
  // eslint-disable-next-line svelte/prefer-writable-derived
  let calificacionesLista = $state<CalificacionConductor[]>([]);

  $effect(() => {
    calificacionesLista = calificaciones.data ?? [];
  });

  const viajes = $derived(historial.data?.pages.flatMap((pagina) => pagina.viajes) ?? []);
  const calificacionesPorViaje = $derived(
    new Map<string, CalificacionConductor>(
      calificacionesLista.map((calificacion) => [calificacion.viajeId, calificacion])
    )
  );
  const pendientesDeCalificar = $derived(
    viajes.filter((viaje) => viaje.estado === 'finalizado' && !calificacionesPorViaje.has(viaje.id))
      .length
  );

  function abrirCalificacion(viajeId: string): void {
    mensajeExito = '';
    viajeCalificando = viajeId;
  }

  function alCalificar(_calificacion: CalificacionConductor): void {
    mensajeExito = 'Calificación enviada correctamente.';
    viajeCalificando = null;
  }
</script>

<svelte:head>
  <title>Historial de viajes · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Historial de viajes"
    descripcion="Revisá tus viajes anteriores y calificá a los choferes de los viajes finalizados."
  />

  {#if pendientesDeCalificar > 0}
    <p
      role="status"
      class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      Tenés {pendientesDeCalificar}
      {pendientesDeCalificar === 1 ? 'viaje finalizado' : 'viajes finalizados'}
      para calificar.
    </p>
  {/if}

  {#if mensajeExito}
    <p
      role="status"
      class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
    >
      {mensajeExito}
    </p>
  {/if}

  {#if calificaciones.isError}
    <div
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      <p>No pudimos cargar tus calificaciones. Podés intentar calificar igual.</p>
      <Button
        variant="outline"
        size="sm"
        onclick={() => void calificaciones.refetch()}
        disabled={calificaciones.isFetching}
      >
        Reintentar calificaciones
      </Button>
    </div>
  {/if}

  {#if historial.isPending}
    <LoadingState
      mensaje="Cargando historial…"
      descripcion="Estamos buscando tus viajes anteriores."
    />
  {:else if historial.isError && viajes.length === 0}
    <ErrorState
      titulo="No pudimos cargar tu historial"
      mensaje={mensajeDeError(historial.error)}
      detalle={detalleDeError(historial.error)}
      reintentando={historial.isFetching}
      onReintentar={() => void historial.refetch()}
    />
  {:else if viajes.length === 0}
    <EmptyState
      titulo="Todavía no tenés viajes"
      descripcion="Cuando completes tu primer viaje, va a aparecer acá con su estado y recorrido."
    />
  {:else}
    <ul class="space-y-4" aria-label="Viajes del historial">
      {#each viajes as viaje (viaje.id)}
        {@const calificacion = calificacionesPorViaje.get(viaje.id) ?? null}
        <li class="space-y-3">
          <TripCard
            {viaje}
            {calificacion}
            calificando={viajeCalificando === viaje.id}
            onCalificar={() => abrirCalificacion(viaje.id)}
          />

          {#if viajeCalificando === viaje.id}
            <RatingForm
              viajeId={viaje.id}
              onCalificada={alCalificar}
              onCancelar={() => (viajeCalificando = null)}
            />
          {/if}
        </li>
      {/each}
    </ul>

    {#if historial.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más viajes.</p>
        <Button
          variant="outline"
          size="sm"
          onclick={() => void historial.fetchNextPage()}
          disabled={historial.isFetchingNextPage}
        >
          Reintentar
        </Button>
      </div>
    {/if}

    {#if historial.hasNextPage}
      <div class="flex justify-center">
        <Button
          variant="outline"
          onclick={() => void historial.fetchNextPage()}
          disabled={historial.isFetchingNextPage}
          aria-busy={historial.isFetchingNextPage}
        >
          {#if historial.isFetchingNextPage}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Cargando más…
          {:else}
            Cargar más
          {/if}
        </Button>
      </div>
    {/if}
  {/if}
</div>
