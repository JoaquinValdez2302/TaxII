<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { codigoDeError, detalleDeError, mensajeDeError } from '$lib/features/admin/errores.js';
  import { vacioUsuarios } from '$lib/features/admin/estado.js';
  import type {
    EstadoCuentaUsuario,
    FiltrosUsuariosAdmin,
    UsuarioAdministracion
  } from '$lib/features/admin/tipos.js';
  import TarjetaUsuario from './TarjetaUsuario.svelte';

  type Props = {
    usuarios: UsuarioAdministracion[];
    total: number | null;
    filtros: FiltrosUsuariosAdmin;
    cargando: boolean;
    error: unknown;
    actualizando: boolean;
    hayMas: boolean;
    cargandoMas: boolean;
    errorCargarMas: boolean;
    usuarioActualId: string | null;
    cambiandoId: string | null;
    errorCambio: unknown;
    onReintentar: () => void;
    onCargarMas: () => void;
    onCambiarEstado: (usuario: UsuarioAdministracion, estado: EstadoCuentaUsuario) => void;
  };

  let {
    usuarios,
    total,
    filtros,
    cargando,
    error,
    actualizando,
    hayMas,
    cargandoMas,
    errorCargarMas,
    usuarioActualId,
    cambiandoId,
    errorCambio,
    onReintentar,
    onCargarMas,
    onCambiarEstado
  }: Props = $props();

  const vacio = $derived(vacioUsuarios(filtros));
  const codigoCambio = $derived(codigoDeError(errorCambio));
  const detalleCambio = $derived(detalleDeError(errorCambio));
</script>

{#if cargando}
  <LoadingState
    mensaje="Cargando cuentas…"
    descripcion="Estamos consultando el listado de usuarios."
  />
{:else if error && usuarios.length === 0}
  <ErrorState
    titulo="No pudimos cargar las cuentas"
    mensaje={mensajeDeError(error)}
    detalle={detalleDeError(error)}
    reintentando={actualizando}
    {onReintentar}
  />
{:else if usuarios.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} />
{:else}
  <div class="space-y-3">
    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {usuarios.length} de {total ?? usuarios.length} cuentas
    </p>

    {#if error}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <p>No pudimos actualizar el listado. Se muestran los últimos datos disponibles.</p>
        <Button variant="outline" size="sm" onclick={onReintentar} disabled={actualizando}>
          Reintentar actualización
        </Button>
      </div>
    {/if}

    {#if errorCambio}
      <div
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        <p>{mensajeDeError(errorCambio)}</p>
        {#if codigoCambio}
          <p class="mt-1 font-mono text-xs">{codigoCambio}</p>
        {/if}
        {#if detalleCambio}
          <p class="mt-1 text-xs text-destructive/80">{detalleCambio}</p>
        {/if}
      </div>
    {/if}

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Cuentas de usuario">
      {#each usuarios as usuario (usuario.id)}
        <li>
          <TarjetaUsuario
            {usuario}
            esUsuarioActual={usuario.id === usuarioActualId}
            cambiando={usuario.id === cambiandoId}
            {onCambiarEstado}
          />
        </li>
      {/each}
    </ul>

    {#if errorCargarMas}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más cuentas.</p>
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
