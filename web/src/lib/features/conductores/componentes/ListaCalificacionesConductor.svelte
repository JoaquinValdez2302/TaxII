<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { Star } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, esConductorNoEncontrado, mensajeDeError } from '../errores.js';
  import { opcionesCalificacionesConductor } from '../queries.js';
  import TarjetaCalificacion from './TarjetaCalificacion.svelte';

  const consulta = createQuery(() => opcionesCalificacionesConductor());

  const calificaciones = $derived(consulta.data ?? []);
  const sinPerfil = $derived(consulta.isError && esConductorNoEncontrado(consulta.error));
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando tus calificaciones…"
    descripcion="Estamos buscando las calificaciones que registraste a pasajeros."
  />
{:else if sinPerfil}
  <EmptyState
    titulo="Necesitás tu perfil de conductor"
    descripcion="Creá tu perfil para consultar las calificaciones que registraste a pasajeros."
    icono={Star}
  >
    <a
      href="/chofer/perfil"
      class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Crear perfil
    </a>
  </EmptyState>
{:else if consulta.isError && calificaciones.length === 0}
  <ErrorState
    titulo="No pudimos cargar tus calificaciones"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if calificaciones.length === 0}
  <EmptyState
    titulo="Todavía no registraste calificaciones"
    descripcion="Cuando califiques a un pasajero al finalizar un viaje, la calificación va a aparecer acá."
    icono={Star}
  />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {calificaciones.length}
      {calificaciones.length === 1 ? 'calificación' : 'calificaciones'}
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

    <ul class="space-y-4" aria-label="Calificaciones registradas a pasajeros">
      {#each calificaciones as calificacion (calificacion.id)}
        <li>
          <TarjetaCalificacion {calificacion} />
        </li>
      {/each}
    </ul>
  </div>
{/if}
