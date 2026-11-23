<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { VACIO_VIAJES } from '$lib/features/operador/estado.js';
  import { detalleDeError, mensajeDeError } from '$lib/features/operador/errores.js';
  import type { EstadoFiltroViaje, Viaje } from '$lib/features/operador/tipos.js';
  import TarjetaViaje from './TarjetaViaje.svelte';

  type Props = {
    viajes: Viaje[];
    total: number | null;
    estado: EstadoFiltroViaje;
    cargando: boolean;
    error: unknown;
    actualizando: boolean;
    hayMas: boolean;
    cargandoMas: boolean;
    errorCargarMas: boolean;
    onReintentar: () => void;
    onCargarMas: () => void;
  };

  let {
    viajes,
    total,
    estado,
    cargando,
    error,
    actualizando,
    hayMas,
    cargandoMas,
    errorCargarMas,
    onReintentar,
    onCargarMas
  }: Props = $props();

  const vacio = $derived(VACIO_VIAJES[estado]);
</script>

{#if cargando}
  <LoadingState
    mensaje="Cargando viajes…"
    descripcion="Estamos consultando la cola de operación."
  />
{:else if error && viajes.length === 0}
  <ErrorState
    titulo="No pudimos cargar los viajes"
    mensaje={mensajeDeError(error)}
    detalle={detalleDeError(error)}
    reintentando={actualizando}
    {onReintentar}
  />
{:else if viajes.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {viajes.length} de {total ?? viajes.length} viajes
    </p>

    {#if error}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <p>No pudimos actualizar la cola. Se muestran los últimos datos disponibles.</p>
        <Button variant="outline" size="sm" onclick={onReintentar} disabled={actualizando}>
          Reintentar actualización
        </Button>
      </div>
    {/if}

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Viajes en operación">
      {#each viajes as viaje (viaje.id)}
        <li>
          <TarjetaViaje {viaje} />
        </li>
      {/each}
    </ul>

    {#if errorCargarMas}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más viajes.</p>
        <Button variant="outline" size="sm" onclick={onCargarMas} disabled={cargandoMas}>
          Reintentar
        </Button>
      </div>
    {/if}

    {#if hayMas}
      <div class="flex justify-center">
        <Button
          variant="outline"
          onclick={onCargarMas}
          disabled={cargandoMas}
          aria-busy={cargandoMas}
        >
          {#if cargandoMas}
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
