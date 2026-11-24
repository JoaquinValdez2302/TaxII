<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import FiltrosOrdenesAdmin from '$lib/features/tarifas/gestion/componentes/FiltrosOrdenesAdmin.svelte';
  import ListaOrdenesAdmin from '$lib/features/tarifas/gestion/componentes/ListaOrdenesAdmin.svelte';
  import SeccionParametros from '$lib/features/tarifas/gestion/componentes/SeccionParametros.svelte';
  import SeccionLiquidaciones from '$lib/features/tarifas/gestion/liquidaciones/componentes/SeccionLiquidaciones.svelte';
  import {
    diaDeFiltro,
    mensajeDiaInvalido,
    mensajeUuidInvalido,
    uuidDeFiltro
  } from '$lib/features/tarifas/gestion/esquemas.js';
  import type {
    EstadoOrdenFiltro,
    FiltrosOrdenesAdmin as FiltrosOrdenesAdminTipo,
    TipoOrdenFiltro
  } from '$lib/features/tarifas/gestion/tipos.js';
  import { cn } from '$lib/utils.js';

  const PESTANAS = ['parametros', 'ordenes', 'liquidaciones'] as const;
  type Pestana = (typeof PESTANAS)[number];

  let pestana = $state<Pestana>('parametros');

  let estadoOrden = $state<EstadoOrdenFiltro>('todos');
  let tipoOrden = $state<TipoOrdenFiltro>('todos');
  let pagador = $state('');
  let viaje = $state('');
  let desdeTexto = $state('');
  let hastaTexto = $state('');

  let botonParametros = $state<HTMLButtonElement | null>(null);
  let botonOrdenes = $state<HTMLButtonElement | null>(null);
  let botonLiquidaciones = $state<HTMLButtonElement | null>(null);

  const errorPagador = $derived(mensajeUuidInvalido(pagador));
  const errorViaje = $derived(mensajeUuidInvalido(viaje));

  const desdeValido = $derived(diaDeFiltro(desdeTexto));
  const hastaValido = $derived(diaDeFiltro(hastaTexto));
  const rangoInvertido = $derived(Boolean(desdeValido && hastaValido && desdeValido > hastaValido));

  const errorDesde = $derived(
    mensajeDiaInvalido(desdeTexto) ??
      (rangoInvertido ? 'La fecha inicial no puede ser posterior a la final.' : undefined)
  );
  const errorHasta = $derived(
    mensajeDiaInvalido(hastaTexto) ??
      (rangoInvertido ? 'La fecha final no puede ser anterior a la inicial.' : undefined)
  );

  // Un UUID o un día incompletos o inválidos se omiten: nunca se consulta con ellos.
  const filtrosOrdenes = $derived<FiltrosOrdenesAdminTipo>({
    estado: estadoOrden === 'todos' ? undefined : estadoOrden,
    tipo: tipoOrden === 'todos' ? undefined : tipoOrden,
    usuarioId: uuidDeFiltro(pagador),
    viajeId: uuidDeFiltro(viaje),
    desde: rangoInvertido ? undefined : desdeValido,
    hasta: rangoInvertido ? undefined : hastaValido
  });

  function seleccionarPestana(destino: Pestana): void {
    pestana = destino;
  }

  function botonDePestana(destino: Pestana): HTMLButtonElement | null {
    if (destino === 'parametros') {
      return botonParametros;
    }
    if (destino === 'ordenes') {
      return botonOrdenes;
    }
    return botonLiquidaciones;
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
    botonDePestana(destino)?.focus();
  }

  function limpiarFiltros(): void {
    estadoOrden = 'todos';
    tipoOrden = 'todos';
    pagador = '';
    viaje = '';
    desdeTexto = '';
    hastaTexto = '';
  }
</script>

<svelte:head>
  <title>Tarifas · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Tarifas"
    descripcion="Consultá la versión vigente de los parámetros, creá una nueva versión, revisá el historial financiero de órdenes con sus reintegros y liquidá períodos de conductores con pago simulado. Un cambio de parámetros afecta sólo a las cotizaciones futuras. Sólo las cuentas con rol administrador ven esta página: el servidor valida el permiso en cada pedido."
  />

  <div
    role="tablist"
    aria-label="Secciones de tarifas"
    class="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-1"
  >
    <button
      type="button"
      role="tab"
      id="pestana-parametros"
      aria-selected={pestana === 'parametros'}
      aria-controls="panel-parametros"
      tabindex={pestana === 'parametros' ? 0 : -1}
      bind:this={botonParametros}
      onclick={() => seleccionarPestana('parametros')}
      onkeydown={(evento) => alPresionarTecla(evento, 'parametros')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'parametros'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Parámetros
    </button>
    <button
      type="button"
      role="tab"
      id="pestana-ordenes"
      aria-selected={pestana === 'ordenes'}
      aria-controls="panel-ordenes"
      tabindex={pestana === 'ordenes' ? 0 : -1}
      bind:this={botonOrdenes}
      onclick={() => seleccionarPestana('ordenes')}
      onkeydown={(evento) => alPresionarTecla(evento, 'ordenes')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'ordenes'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Órdenes
    </button>
    <button
      type="button"
      role="tab"
      id="pestana-liquidaciones"
      aria-selected={pestana === 'liquidaciones'}
      aria-controls="panel-liquidaciones"
      tabindex={pestana === 'liquidaciones' ? 0 : -1}
      bind:this={botonLiquidaciones}
      onclick={() => seleccionarPestana('liquidaciones')}
      onkeydown={(evento) => alPresionarTecla(evento, 'liquidaciones')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'liquidaciones'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Liquidaciones
    </button>
  </div>

  <div
    id="panel-parametros"
    role="tabpanel"
    aria-labelledby="pestana-parametros"
    tabindex="0"
    hidden={pestana !== 'parametros'}
    class="space-y-4"
  >
    <SeccionParametros habilitada={pestana === 'parametros'} />
  </div>

  <div
    id="panel-ordenes"
    role="tabpanel"
    aria-labelledby="pestana-ordenes"
    tabindex="0"
    hidden={pestana !== 'ordenes'}
    class="space-y-4"
  >
    <FiltrosOrdenesAdmin
      bind:estado={estadoOrden}
      bind:tipo={tipoOrden}
      bind:usuarioId={pagador}
      bind:viajeId={viaje}
      bind:desde={desdeTexto}
      bind:hasta={hastaTexto}
      errorUsuario={errorPagador}
      {errorViaje}
      {errorDesde}
      {errorHasta}
      onLimpiar={limpiarFiltros}
    />

    <ListaOrdenesAdmin filtros={filtrosOrdenes} habilitada={pestana === 'ordenes'} />
  </div>

  <div
    id="panel-liquidaciones"
    role="tabpanel"
    aria-labelledby="pestana-liquidaciones"
    tabindex="0"
    hidden={pestana !== 'liquidaciones'}
    class="space-y-4"
  >
    <SeccionLiquidaciones habilitada={pestana === 'liquidaciones'} />
  </div>
</div>
