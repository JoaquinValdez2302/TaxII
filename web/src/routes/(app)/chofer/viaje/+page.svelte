<script lang="ts">
  import { goto } from '$app/navigation';
  import { createQuery } from '@tanstack/svelte-query';
  import { ClipboardList, LayoutDashboard, Route } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { detalleDeError, mensajeDeError } from '$lib/features/viajes/errores.js';
  import { opcionesViajeActivo } from '$lib/features/viajes/queries.js';

  const consulta = createQuery(() => opcionesViajeActivo());
  const viaje = $derived(consulta.data ?? null);

  // `goto` no desmonta la página de inmediato: sin esta guarda el efecto podría
  // dispararse otra vez si la consulta se actualiza mientras navega.
  let redirigido = false;

  $effect(() => {
    if (!viaje || redirigido) {
      return;
    }
    redirigido = true;
    void goto(`/chofer/viaje/${encodeURIComponent(viaje.id)}`, { replaceState: true });
  });
</script>

<svelte:head>
  <title>Viaje activo · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Viaje activo"
    descripcion="Abrimos directamente el viaje que tenés asignado en este momento."
  />

  {#if consulta.isError}
    <ErrorState
      titulo="No pudimos buscar tu viaje activo"
      mensaje={mensajeDeError(consulta.error)}
      detalle={detalleDeError(consulta.error)}
      reintentando={consulta.isFetching}
      onReintentar={() => void consulta.refetch()}
    />
  {:else if consulta.isPending || viaje}
    <LoadingState
      mensaje="Buscando tu viaje activo…"
      descripcion={viaje
        ? 'Encontramos un viaje asignado. Estamos abriendo su detalle.'
        : 'Estamos consultando el backend.'}
    />
  {:else}
    <EmptyState
      titulo="No tenés un viaje activo"
      descripcion="Cuando aceptes una oferta o tengas un viaje asignado, va a aparecer acá."
      icono={Route}
    >
      <div class="flex flex-wrap items-center justify-center gap-2">
        <a
          href="/chofer/ofertas"
          class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ClipboardList class="size-4" aria-hidden="true" />
          Ver ofertas de viaje
        </a>
        <a
          href="/chofer"
          class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <LayoutDashboard class="size-4" aria-hidden="true" />
          Ir al panel
        </a>
      </div>
    </EmptyState>
  {/if}
</div>
