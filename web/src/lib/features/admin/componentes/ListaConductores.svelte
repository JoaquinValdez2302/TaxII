<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { VACIO_CONDUCTORES } from '$lib/features/admin/estado.js';
  import { detalleDeError, mensajeDeError } from '$lib/features/admin/errores.js';
  import type {
    ConductorAdministracion,
    EstadoHabilitacionFiltro
  } from '$lib/features/admin/tipos.js';
  import TarjetaConductor from './TarjetaConductor.svelte';

  type Props = {
    conductores: ConductorAdministracion[];
    total: number | null;
    estado: EstadoHabilitacionFiltro;
    cargando: boolean;
    error: unknown;
    actualizando: boolean;
    hayMas: boolean;
    cargandoMas: boolean;
    errorCargarMas: boolean;
    revisando: boolean;
    onReintentar: () => void;
    onCargarMas: () => void;
    onRevisar: (conductor: ConductorAdministracion) => void;
  };

  let {
    conductores,
    total,
    estado,
    cargando,
    error,
    actualizando,
    hayMas,
    cargandoMas,
    errorCargarMas,
    revisando,
    onReintentar,
    onCargarMas,
    onRevisar
  }: Props = $props();

  const vacio = $derived(VACIO_CONDUCTORES[estado]);
</script>

{#if cargando}
  <LoadingState
    mensaje="Cargando conductores…"
    descripcion="Estamos consultando la cola de habilitación."
  />
{:else if error && conductores.length === 0}
  <ErrorState
    titulo="No pudimos cargar los conductores"
    mensaje={mensajeDeError(error)}
    detalle={detalleDeError(error)}
    reintentando={actualizando}
    {onReintentar}
  />
{:else if conductores.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {conductores.length} de {total ?? conductores.length} conductores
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

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Conductores en revisión">
      {#each conductores as conductor (conductor.usuarioId)}
        <li>
          <TarjetaConductor {conductor} {revisando} {onRevisar} />
        </li>
      {/each}
    </ul>

    {#if errorCargarMas}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más conductores.</p>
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
