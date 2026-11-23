<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, RefreshCw } from '@lucide/svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import FiltrosSolicitudes from '$lib/features/operador/componentes/FiltrosSolicitudes.svelte';
  import FiltrosViajes from '$lib/features/operador/componentes/FiltrosViajes.svelte';
  import ListaSolicitudes from '$lib/features/operador/componentes/ListaSolicitudes.svelte';
  import ListaViajes from '$lib/features/operador/componentes/ListaViajes.svelte';
  import {
    opcionesSolicitudesOperacion,
    opcionesViajesOperacion
  } from '$lib/features/operador/queries.js';
  import { aplanarSinDuplicados } from '$lib/features/operador/paginas.js';
  import type {
    EstadoFiltroSolicitud,
    EstadoFiltroViaje,
    FiltrosSolicitudesOperacion,
    FiltrosViajesOperacion
  } from '$lib/features/operador/tipos.js';
  import { idDeFiltro, mensajeIdInvalido } from '$lib/features/operador/validacion.js';
  import { cn } from '$lib/utils.js';

  const PESTANAS = ['viajes', 'solicitudes'] as const;
  type Pestana = (typeof PESTANAS)[number];

  let pestana = $state<Pestana>('viajes');

  let estadoViajes = $state<EstadoFiltroViaje>('activo');
  let conductorViajes = $state('');
  let clienteViajes = $state('');
  let estadoSolicitudes = $state<EstadoFiltroSolicitud>('buscando');
  let clienteSolicitudes = $state('');

  let botonViajes = $state<HTMLButtonElement | null>(null);
  let botonSolicitudes = $state<HTMLButtonElement | null>(null);

  const errorConductor = $derived(mensajeIdInvalido(conductorViajes));
  const errorClienteViajes = $derived(mensajeIdInvalido(clienteViajes));
  const errorClienteSolicitudes = $derived(mensajeIdInvalido(clienteSolicitudes));

  // Un UUID incompleto o inválido se omite del filtro: nunca se consulta con él.
  const filtrosViajes = $derived<FiltrosViajesOperacion>({
    estado: estadoViajes,
    conductorUsuarioId: idDeFiltro(conductorViajes),
    clienteUsuarioId: idDeFiltro(clienteViajes)
  });

  const filtrosSolicitudes = $derived<FiltrosSolicitudesOperacion>({
    estado: estadoSolicitudes,
    clienteUsuarioId: idDeFiltro(clienteSolicitudes)
  });

  // Sólo la pestaña activa consulta el backend; al cambiarla, la otra cola se desactiva.
  const viajes = createInfiniteQuery(() => ({
    ...opcionesViajesOperacion(filtrosViajes),
    enabled: pestana === 'viajes'
  }));

  const solicitudes = createInfiniteQuery(() => ({
    ...opcionesSolicitudesOperacion(filtrosSolicitudes),
    enabled: pestana === 'solicitudes'
  }));

  const paginasViajes = $derived(viajes.data?.pages ?? []);
  const listaViajes = $derived(aplanarSinDuplicados(paginasViajes.map((pagina) => pagina.viajes)));
  const totalViajes = $derived(paginasViajes[0]?.total ?? null);

  const paginasSolicitudes = $derived(solicitudes.data?.pages ?? []);
  const listaSolicitudes = $derived(
    aplanarSinDuplicados(paginasSolicitudes.map((pagina) => pagina.solicitudes))
  );
  const totalSolicitudes = $derived(paginasSolicitudes[0]?.total ?? null);

  const actualizando = $derived(pestana === 'viajes' ? viajes.isFetching : solicitudes.isFetching);

  function seleccionarPestana(destino: Pestana): void {
    pestana = destino;
  }

  function alPresionarTecla(evento: KeyboardEvent, actual: Pestana): void {
    const indice = PESTANAS.indexOf(actual);
    let destino: Pestana | null = null;

    if (evento.key === 'ArrowRight') {
      destino = PESTANAS[(indice + 1) % PESTANAS.length];
    } else if (evento.key === 'ArrowLeft') {
      destino = PESTANAS[(indice - 1 + PESTANAS.length) % PESTANAS.length];
    } else if (evento.key === 'Home') {
      destino = PESTANAS[0];
    } else if (evento.key === 'End') {
      destino = PESTANAS[PESTANAS.length - 1];
    }

    if (!destino) {
      return;
    }

    evento.preventDefault();
    seleccionarPestana(destino);
    (destino === 'viajes' ? botonViajes : botonSolicitudes)?.focus();
  }

  function actualizar(): void {
    if (pestana === 'viajes') {
      void viajes.refetch();
    } else {
      void solicitudes.refetch();
    }
  }

  function limpiarFiltrosViajes(): void {
    estadoViajes = 'activo';
    conductorViajes = '';
    clienteViajes = '';
  }

  function limpiarFiltrosSolicitudes(): void {
    estadoSolicitudes = 'buscando';
    clienteSolicitudes = '';
  }
</script>

<svelte:head>
  <title>Operación de viajes · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Operación de viajes"
    descripcion="Supervisá la cola de viajes y las solicitudes de despacho. Las colas se actualizan solas cada 15 segundos."
  >
    <Button variant="outline" onclick={actualizar} disabled={actualizando} aria-busy={actualizando}>
      {#if actualizando}
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Actualizando…
      {:else}
        <RefreshCw class="size-4" aria-hidden="true" />
        Actualizar
      {/if}
    </Button>
  </PageHeader>

  <div
    role="tablist"
    aria-label="Colas de operación"
    class="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-1"
  >
    <button
      type="button"
      role="tab"
      id="pestana-viajes"
      aria-selected={pestana === 'viajes'}
      aria-controls="panel-viajes"
      tabindex={pestana === 'viajes' ? 0 : -1}
      bind:this={botonViajes}
      onclick={() => seleccionarPestana('viajes')}
      onkeydown={(evento) => alPresionarTecla(evento, 'viajes')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'viajes'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Viajes
    </button>
    <button
      type="button"
      role="tab"
      id="pestana-solicitudes"
      aria-selected={pestana === 'solicitudes'}
      aria-controls="panel-solicitudes"
      tabindex={pestana === 'solicitudes' ? 0 : -1}
      bind:this={botonSolicitudes}
      onclick={() => seleccionarPestana('solicitudes')}
      onkeydown={(evento) => alPresionarTecla(evento, 'solicitudes')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'solicitudes'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Solicitudes
    </button>
  </div>

  <div
    id="panel-viajes"
    role="tabpanel"
    aria-labelledby="pestana-viajes"
    tabindex="0"
    hidden={pestana !== 'viajes'}
    class="space-y-4"
  >
    <FiltrosViajes
      bind:estado={estadoViajes}
      bind:conductorUsuarioId={conductorViajes}
      bind:clienteUsuarioId={clienteViajes}
      {errorConductor}
      errorCliente={errorClienteViajes}
      onLimpiar={limpiarFiltrosViajes}
    />

    <ListaViajes
      viajes={listaViajes}
      total={totalViajes}
      estado={estadoViajes}
      cargando={viajes.isPending}
      error={viajes.error}
      actualizando={viajes.isFetching}
      hayMas={viajes.hasNextPage}
      cargandoMas={viajes.isFetchingNextPage}
      errorCargarMas={viajes.isFetchNextPageError}
      onReintentar={() => void viajes.refetch()}
      onCargarMas={() => void viajes.fetchNextPage()}
    />
  </div>

  <div
    id="panel-solicitudes"
    role="tabpanel"
    aria-labelledby="pestana-solicitudes"
    tabindex="0"
    hidden={pestana !== 'solicitudes'}
    class="space-y-4"
  >
    <FiltrosSolicitudes
      bind:estado={estadoSolicitudes}
      bind:clienteUsuarioId={clienteSolicitudes}
      errorCliente={errorClienteSolicitudes}
      onLimpiar={limpiarFiltrosSolicitudes}
    />

    <ListaSolicitudes
      solicitudes={listaSolicitudes}
      total={totalSolicitudes}
      estado={estadoSolicitudes}
      cargando={solicitudes.isPending}
      error={solicitudes.error}
      actualizando={solicitudes.isFetching}
      hayMas={solicitudes.hasNextPage}
      cargandoMas={solicitudes.isFetchingNextPage}
      errorCargarMas={solicitudes.isFetchNextPageError}
      onReintentar={() => void solicitudes.refetch()}
      onCargarMas={() => void solicitudes.fetchNextPage()}
    />
  </div>
</div>
