<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { VACIO_SOLICITUDES } from '$lib/features/operador/estado.js';
  import { detalleDeError, mensajeDeError } from '$lib/features/operador/errores.js';
  import type { EstadoFiltroSolicitud, SolicitudOperacion } from '$lib/features/operador/tipos.js';
  import TarjetaSolicitud from './TarjetaSolicitud.svelte';

  type Props = {
    solicitudes: SolicitudOperacion[];
    total: number | null;
    estado: EstadoFiltroSolicitud;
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
    solicitudes,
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

  const vacio = $derived(VACIO_SOLICITUDES[estado]);
</script>

{#if cargando}
  <LoadingState
    mensaje="Cargando solicitudes…"
    descripcion="Estamos consultando la cola de despacho."
  />
{:else if error && solicitudes.length === 0}
  <ErrorState
    titulo="No pudimos cargar las solicitudes"
    mensaje={mensajeDeError(error)}
    detalle={detalleDeError(error)}
    reintentando={actualizando}
    {onReintentar}
  />
{:else if solicitudes.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {solicitudes.length} de {total ?? solicitudes.length} solicitudes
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

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Solicitudes en operación">
      {#each solicitudes as solicitud (solicitud.id)}
        <li>
          <TarjetaSolicitud {solicitud} />
        </li>
      {/each}
    </ul>

    {#if errorCargarMas}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más solicitudes.</p>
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
