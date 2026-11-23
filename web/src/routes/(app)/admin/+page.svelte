<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle, RefreshCw } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import FiltrosConductores from '$lib/features/admin/componentes/FiltrosConductores.svelte';
  import FiltrosVehiculos from '$lib/features/admin/componentes/FiltrosVehiculos.svelte';
  import FormularioHabilitacion from '$lib/features/admin/componentes/FormularioHabilitacion.svelte';
  import ListaConductores from '$lib/features/admin/componentes/ListaConductores.svelte';
  import ListaVehiculos from '$lib/features/admin/componentes/ListaVehiculos.svelte';
  import { ETIQUETAS_HABILITACION } from '$lib/features/admin/estado.js';
  import {
    usarMutacionRevisarConductor,
    usarMutacionRevisarVehiculo
  } from '$lib/features/admin/mutaciones.js';
  import { aplanarSinDuplicados } from '$lib/features/admin/paginas.js';
  import { opcionesConductoresAdmin, opcionesVehiculosAdmin } from '$lib/features/admin/queries.js';
  import type {
    ConductorAdministracion,
    EstadoHabilitacionFiltro,
    EstadoOperativoFiltro,
    FiltrosConductoresAdmin,
    FiltrosVehiculosAdmin,
    VehiculoAdministracion
  } from '$lib/features/admin/tipos.js';
  import {
    idDeFiltro,
    mensajeIdInvalido,
    type DatosHabilitacion
  } from '$lib/features/admin/validacion.js';
  import { cn } from '$lib/utils.js';

  const PESTANAS = ['conductores', 'vehiculos'] as const;
  type Pestana = (typeof PESTANAS)[number];

  let pestana = $state<Pestana>('conductores');

  let estadoConductores = $state<EstadoHabilitacionFiltro>('pendiente');
  let operativoConductores = $state<EstadoOperativoFiltro>('todos');
  let estadoVehiculos = $state<EstadoHabilitacionFiltro>('pendiente');
  let conductorVehiculos = $state('');

  let botonConductores = $state<HTMLButtonElement | null>(null);
  let botonVehiculos = $state<HTMLButtonElement | null>(null);

  let conductorEnRevision = $state<ConductorAdministracion | null>(null);
  let vehiculoEnRevision = $state<VehiculoAdministracion | null>(null);
  // Una clave por intención: se conserva si el envío falla y se descarta al confirmar.
  let claveRevision = $state('');
  let claveDeId = $state<string | null>(null);
  let mensajeExito = $state('');

  const errorConductorVehiculos = $derived(mensajeIdInvalido(conductorVehiculos));

  const filtrosConductores = $derived<FiltrosConductoresAdmin>({
    estadoHabilitacion: estadoConductores === 'todas' ? undefined : estadoConductores,
    estadoOperativo: operativoConductores === 'todos' ? undefined : operativoConductores
  });

  // Un UUID incompleto o inválido se omite del filtro: nunca se consulta con él.
  const filtrosVehiculos = $derived<FiltrosVehiculosAdmin>({
    estadoHabilitacion: estadoVehiculos === 'todas' ? undefined : estadoVehiculos,
    conductorUsuarioId: idDeFiltro(conductorVehiculos)
  });

  // Sólo la pestaña activa consulta el backend; al cambiarla, la otra cola se desactiva.
  const consultaConductores = createInfiniteQuery(() => ({
    ...opcionesConductoresAdmin(filtrosConductores),
    enabled: pestana === 'conductores'
  }));

  const consultaVehiculos = createInfiniteQuery(() => ({
    ...opcionesVehiculosAdmin(filtrosVehiculos),
    enabled: pestana === 'vehiculos'
  }));

  const mutacionConductor = usarMutacionRevisarConductor();
  const mutacionVehiculo = usarMutacionRevisarVehiculo();

  const paginasConductores = $derived(consultaConductores.data?.pages ?? []);
  const listaConductores = $derived(
    aplanarSinDuplicados(
      paginasConductores.map((pagina) => pagina.conductores),
      (conductor) => conductor.usuarioId
    )
  );
  const totalConductores = $derived(paginasConductores[0]?.total ?? null);

  const paginasVehiculos = $derived(consultaVehiculos.data?.pages ?? []);
  const listaVehiculos = $derived(
    aplanarSinDuplicados(
      paginasVehiculos.map((pagina) => pagina.vehiculos),
      (vehiculo) => vehiculo.id
    )
  );
  const totalVehiculos = $derived(paginasVehiculos[0]?.total ?? null);

  const actualizando = $derived(
    pestana === 'conductores' ? consultaConductores.isFetching : consultaVehiculos.isFetching
  );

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
    (destino === 'conductores' ? botonConductores : botonVehiculos)?.focus();
  }

  function actualizar(): void {
    if (pestana === 'conductores') {
      void consultaConductores.refetch();
    } else {
      void consultaVehiculos.refetch();
    }
  }

  function limpiarFiltrosConductores(): void {
    estadoConductores = 'pendiente';
    operativoConductores = 'todos';
  }

  function limpiarFiltrosVehiculos(): void {
    estadoVehiculos = 'pendiente';
    conductorVehiculos = '';
  }

  /** Reutiliza la clave mientras la intención siga siendo la misma. */
  function clavePara(id: string): void {
    if (claveDeId !== id || !claveRevision) {
      claveRevision = crearClaveIdempotencia();
      claveDeId = id;
    }
  }

  function abrirRevisionConductor(conductor: ConductorAdministracion): void {
    clavePara(conductor.usuarioId);
    mensajeExito = '';
    mutacionConductor.reset();
    mutacionVehiculo.reset();
    vehiculoEnRevision = null;
    conductorEnRevision = conductor;
  }

  function cerrarRevisionConductor(): void {
    conductorEnRevision = null;
    mutacionConductor.reset();
  }

  function abrirRevisionVehiculo(vehiculo: VehiculoAdministracion): void {
    clavePara(vehiculo.id);
    mensajeExito = '';
    mutacionConductor.reset();
    mutacionVehiculo.reset();
    conductorEnRevision = null;
    vehiculoEnRevision = vehiculo;
  }

  function cerrarRevisionVehiculo(): void {
    vehiculoEnRevision = null;
    mutacionVehiculo.reset();
  }

  function registrarExito(estado: DatosHabilitacion['estado']): void {
    mensajeExito = `Habilitación registrada: «${ETIQUETAS_HABILITACION[estado]}».`;
    claveRevision = '';
    claveDeId = null;
  }

  function guardarConductor(datos: DatosHabilitacion): void {
    const conductor = conductorEnRevision;
    if (!conductor) {
      return;
    }
    mutacionConductor.mutate(
      { usuarioId: conductor.usuarioId, datos, claveIdempotencia: claveRevision },
      {
        onSuccess: () => {
          conductorEnRevision = null;
          registrarExito(datos.estado);
        }
      }
    );
  }

  function guardarVehiculo(datos: DatosHabilitacion): void {
    const vehiculo = vehiculoEnRevision;
    if (!vehiculo) {
      return;
    }
    mutacionVehiculo.mutate(
      { vehiculoId: vehiculo.id, datos, claveIdempotencia: claveRevision },
      {
        onSuccess: () => {
          vehiculoEnRevision = null;
          registrarExito(datos.estado);
        }
      }
    );
  }
</script>

<svelte:head>
  <title>Administración · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Administración"
    descripcion="Revisá la documentación de conductores y vehículos y registrá la decisión de habilitación. La cola se actualiza sola cada 15 segundos. Sólo las cuentas con rol administrador pueden verla: el servidor valida el permiso en cada pedido."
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
    aria-label="Secciones de administración"
    class="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-1"
  >
    <button
      type="button"
      role="tab"
      id="pestana-conductores"
      aria-selected={pestana === 'conductores'}
      aria-controls="panel-conductores"
      tabindex={pestana === 'conductores' ? 0 : -1}
      bind:this={botonConductores}
      onclick={() => seleccionarPestana('conductores')}
      onkeydown={(evento) => alPresionarTecla(evento, 'conductores')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'conductores'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Conductores
    </button>
    <button
      type="button"
      role="tab"
      id="pestana-vehiculos"
      aria-selected={pestana === 'vehiculos'}
      aria-controls="panel-vehiculos"
      tabindex={pestana === 'vehiculos' ? 0 : -1}
      bind:this={botonVehiculos}
      onclick={() => seleccionarPestana('vehiculos')}
      onkeydown={(evento) => alPresionarTecla(evento, 'vehiculos')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'vehiculos'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Vehículos
    </button>
  </div>

  {#if mensajeExito}
    <p
      role="status"
      class="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
    >
      <CircleCheck class="size-4" aria-hidden="true" />
      {mensajeExito}
    </p>
  {/if}

  <div
    id="panel-conductores"
    role="tabpanel"
    aria-labelledby="pestana-conductores"
    tabindex="0"
    hidden={pestana !== 'conductores'}
    class="space-y-4"
  >
    <FiltrosConductores
      bind:estadoHabilitacion={estadoConductores}
      bind:estadoOperativo={operativoConductores}
      onLimpiar={limpiarFiltrosConductores}
    />

    {#if conductorEnRevision}
      {#key conductorEnRevision.usuarioId}
        <FormularioHabilitacion
          titulo="Revisar habilitación del conductor"
          sujeto={conductorEnRevision.nombre ?? 'Conductor sin nombre'}
          estadoActual={conductorEnRevision.estadoHabilitacion}
          motivoActual={conductorEnRevision.motivoHabilitacion}
          guardando={mutacionConductor.isPending}
          error={mutacionConductor.error}
          onGuardar={guardarConductor}
          onCancelar={cerrarRevisionConductor}
        />
      {/key}
    {/if}

    <ListaConductores
      conductores={listaConductores}
      total={totalConductores}
      estado={estadoConductores}
      cargando={consultaConductores.isPending}
      error={consultaConductores.error}
      actualizando={consultaConductores.isFetching}
      hayMas={consultaConductores.hasNextPage}
      cargandoMas={consultaConductores.isFetchingNextPage}
      errorCargarMas={consultaConductores.isFetchNextPageError}
      revisando={conductorEnRevision !== null}
      onReintentar={() => void consultaConductores.refetch()}
      onCargarMas={() => void consultaConductores.fetchNextPage()}
      onRevisar={abrirRevisionConductor}
    />
  </div>

  <div
    id="panel-vehiculos"
    role="tabpanel"
    aria-labelledby="pestana-vehiculos"
    tabindex="0"
    hidden={pestana !== 'vehiculos'}
    class="space-y-4"
  >
    <FiltrosVehiculos
      bind:estadoHabilitacion={estadoVehiculos}
      bind:conductorUsuarioId={conductorVehiculos}
      errorConductor={errorConductorVehiculos}
      onLimpiar={limpiarFiltrosVehiculos}
    />

    {#if vehiculoEnRevision}
      {#key vehiculoEnRevision.id}
        <FormularioHabilitacion
          titulo="Revisar habilitación del vehículo"
          sujeto="{vehiculoEnRevision.patente} · {vehiculoEnRevision.marca} {vehiculoEnRevision.modelo}"
          estadoActual={vehiculoEnRevision.estadoHabilitacion}
          motivoActual={vehiculoEnRevision.motivoHabilitacion}
          guardando={mutacionVehiculo.isPending}
          error={mutacionVehiculo.error}
          onGuardar={guardarVehiculo}
          onCancelar={cerrarRevisionVehiculo}
        />
      {/key}
    {/if}

    <ListaVehiculos
      vehiculos={listaVehiculos}
      total={totalVehiculos}
      estado={estadoVehiculos}
      cargando={consultaVehiculos.isPending}
      error={consultaVehiculos.error}
      actualizando={consultaVehiculos.isFetching}
      hayMas={consultaVehiculos.hasNextPage}
      cargandoMas={consultaVehiculos.isFetchingNextPage}
      errorCargarMas={consultaVehiculos.isFetchNextPageError}
      revisando={vehiculoEnRevision !== null}
      onReintentar={() => void consultaVehiculos.refetch()}
      onCargarMas={() => void consultaVehiculos.fetchNextPage()}
      onRevisar={abrirRevisionVehiculo}
    />
  </div>
</div>
