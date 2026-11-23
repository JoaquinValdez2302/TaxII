<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { VACIO_VEHICULOS } from '$lib/features/admin/estado.js';
  import { detalleDeError, mensajeDeError } from '$lib/features/admin/errores.js';
  import type {
    EstadoHabilitacionFiltro,
    VehiculoAdministracion
  } from '$lib/features/admin/tipos.js';
  import TarjetaVehiculo from './TarjetaVehiculo.svelte';

  type Props = {
    vehiculos: VehiculoAdministracion[];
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
    onRevisar: (vehiculo: VehiculoAdministracion) => void;
  };

  let {
    vehiculos,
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

  const vacio = $derived(VACIO_VEHICULOS[estado]);
</script>

{#if cargando}
  <LoadingState
    mensaje="Cargando vehículos…"
    descripcion="Estamos consultando la cola de habilitación."
  />
{:else if error && vehiculos.length === 0}
  <ErrorState
    titulo="No pudimos cargar los vehículos"
    mensaje={mensajeDeError(error)}
    detalle={detalleDeError(error)}
    reintentando={actualizando}
    {onReintentar}
  />
{:else if vehiculos.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {vehiculos.length} de {total ?? vehiculos.length} vehículos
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

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Vehículos en revisión">
      {#each vehiculos as vehiculo (vehiculo.id)}
        <li>
          <TarjetaVehiculo {vehiculo} {revisando} {onRevisar} />
        </li>
      {/each}
    </ul>

    {#if errorCargarMas}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más vehículos.</p>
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
