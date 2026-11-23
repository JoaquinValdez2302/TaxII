<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle, RefreshCw, UserPlus } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import FiltrosConductores from '$lib/features/admin/componentes/FiltrosConductores.svelte';
  import FiltrosUsuarios from '$lib/features/admin/componentes/FiltrosUsuarios.svelte';
  import FiltrosVehiculos from '$lib/features/admin/componentes/FiltrosVehiculos.svelte';
  import FormularioAltaUsuario from '$lib/features/admin/componentes/FormularioAltaUsuario.svelte';
  import FormularioHabilitacion from '$lib/features/admin/componentes/FormularioHabilitacion.svelte';
  import ListaConductores from '$lib/features/admin/componentes/ListaConductores.svelte';
  import ListaUsuarios from '$lib/features/admin/componentes/ListaUsuarios.svelte';
  import ListaVehiculos from '$lib/features/admin/componentes/ListaVehiculos.svelte';
  import { ETIQUETAS_HABILITACION } from '$lib/features/admin/estado.js';
  import {
    usarMutacionCambiarEstadoUsuario,
    usarMutacionCrearUsuarioAdmin,
    usarMutacionRevisarConductor,
    usarMutacionRevisarVehiculo
  } from '$lib/features/admin/mutaciones.js';
  import { aplanarSinDuplicados } from '$lib/features/admin/paginas.js';
  import {
    opcionesConductoresAdmin,
    opcionesUsuariosAdmin,
    opcionesVehiculosAdmin
  } from '$lib/features/admin/queries.js';
  import type {
    ConductorAdministracion,
    EstadoCuentaFiltro,
    EstadoCuentaUsuario,
    EstadoHabilitacionFiltro,
    EstadoOperativoFiltro,
    FiltrosConductoresAdmin,
    FiltrosUsuariosAdmin,
    FiltrosVehiculosAdmin,
    RolUsuarioFiltro,
    UsuarioAdministracion,
    VehiculoAdministracion
  } from '$lib/features/admin/tipos.js';
  import {
    idDeFiltro,
    mensajeIdInvalido,
    type DatosAltaUsuario,
    type DatosHabilitacion
  } from '$lib/features/admin/validacion.js';
  import { cn } from '$lib/utils.js';

  const PESTANAS = ['conductores', 'vehiculos', 'cuentas'] as const;
  type Pestana = (typeof PESTANAS)[number];

  let pestana = $state<Pestana>('conductores');

  let estadoConductores = $state<EstadoHabilitacionFiltro>('pendiente');
  let operativoConductores = $state<EstadoOperativoFiltro>('todos');
  let estadoVehiculos = $state<EstadoHabilitacionFiltro>('pendiente');
  let conductorVehiculos = $state('');

  let rolCuentas = $state<RolUsuarioFiltro>('todos');
  let estadoCuentas = $state<EstadoCuentaFiltro>('todos');
  // `buscarTexto` es lo que se escribe; `buscarAplicado` es lo que consulta la API.
  let buscarTexto = $state('');
  let buscarAplicado = $state('');

  let botonConductores = $state<HTMLButtonElement | null>(null);
  let botonVehiculos = $state<HTMLButtonElement | null>(null);
  let botonCuentas = $state<HTMLButtonElement | null>(null);

  let conductorEnRevision = $state<ConductorAdministracion | null>(null);
  let vehiculoEnRevision = $state<VehiculoAdministracion | null>(null);
  // Una clave por intención: se conserva si el envío falla y se descarta al confirmar.
  let claveRevision = $state('');
  let claveDeId = $state<string | null>(null);
  let mensajeExito = $state('');

  let mostrandoAltaCuenta = $state(false);
  let claveAltaCuenta = $state('');
  let usuarioCambiando = $state<string | null>(null);

  const errorConductorVehiculos = $derived(mensajeIdInvalido(conductorVehiculos));
  const usuarioActualId = $derived(sesion.usuario?.id ?? null);

  const filtrosConductores = $derived<FiltrosConductoresAdmin>({
    estadoHabilitacion: estadoConductores === 'todas' ? undefined : estadoConductores,
    estadoOperativo: operativoConductores === 'todos' ? undefined : operativoConductores
  });

  // Un UUID incompleto o inválido se omite del filtro: nunca se consulta con él.
  const filtrosVehiculos = $derived<FiltrosVehiculosAdmin>({
    estadoHabilitacion: estadoVehiculos === 'todas' ? undefined : estadoVehiculos,
    conductorUsuarioId: idDeFiltro(conductorVehiculos)
  });

  const filtrosUsuarios = $derived<FiltrosUsuariosAdmin>({
    rol: rolCuentas === 'todos' ? undefined : rolCuentas,
    estado: estadoCuentas === 'todos' ? undefined : estadoCuentas,
    buscar: buscarAplicado.trim().slice(0, 100) || undefined
  });

  // Sólo la pestaña activa consulta el backend; al cambiarla, las otras colas se desactivan.
  const consultaConductores = createInfiniteQuery(() => ({
    ...opcionesConductoresAdmin(filtrosConductores),
    enabled: pestana === 'conductores'
  }));

  const consultaVehiculos = createInfiniteQuery(() => ({
    ...opcionesVehiculosAdmin(filtrosVehiculos),
    enabled: pestana === 'vehiculos'
  }));

  const consultaUsuarios = createInfiniteQuery(() => ({
    ...opcionesUsuariosAdmin(filtrosUsuarios),
    enabled: pestana === 'cuentas'
  }));

  const mutacionConductor = usarMutacionRevisarConductor();
  const mutacionVehiculo = usarMutacionRevisarVehiculo();
  const mutacionEstadoUsuario = usarMutacionCambiarEstadoUsuario();
  const mutacionAltaUsuario = usarMutacionCrearUsuarioAdmin();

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

  const paginasUsuarios = $derived(consultaUsuarios.data?.pages ?? []);
  const listaUsuarios = $derived(
    aplanarSinDuplicados(
      paginasUsuarios.map((pagina) => pagina.usuarios),
      (usuario) => usuario.id
    )
  );
  const totalUsuarios = $derived(paginasUsuarios[0]?.total ?? null);

  const actualizando = $derived(
    pestana === 'conductores'
      ? consultaConductores.isFetching
      : pestana === 'vehiculos'
        ? consultaVehiculos.isFetching
        : consultaUsuarios.isFetching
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
    if (destino === 'conductores') {
      botonConductores?.focus();
    } else if (destino === 'vehiculos') {
      botonVehiculos?.focus();
    } else {
      botonCuentas?.focus();
    }
  }

  function actualizar(): void {
    if (pestana === 'conductores') {
      void consultaConductores.refetch();
    } else if (pestana === 'vehiculos') {
      void consultaVehiculos.refetch();
    } else {
      void consultaUsuarios.refetch();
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

  function limpiarFiltrosCuentas(): void {
    rolCuentas = 'todos';
    estadoCuentas = 'todos';
    buscarTexto = '';
    buscarAplicado = '';
  }

  function aplicarBusqueda(): void {
    buscarAplicado = buscarTexto;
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

  function cambiarEstadoCuenta(usuario: UsuarioAdministracion, estado: EstadoCuentaUsuario): void {
    mutacionEstadoUsuario.reset();
    mensajeExito = '';
    usuarioCambiando = usuario.id;
    mutacionEstadoUsuario.mutate(
      { usuarioId: usuario.id, estado },
      {
        onSuccess: () => {
          mensajeExito =
            estado === 'bloqueado'
              ? `Cuenta de ${usuario.nombre} bloqueada.`
              : `Cuenta de ${usuario.nombre} reactivada.`;
        },
        onSettled: () => {
          usuarioCambiando = null;
        }
      }
    );
  }

  function abrirAltaCuenta(): void {
    if (mostrandoAltaCuenta) {
      return;
    }
    mutacionEstadoUsuario.reset();
    mutacionAltaUsuario.reset();
    mensajeExito = '';
    claveAltaCuenta = crearClaveIdempotencia();
    mostrandoAltaCuenta = true;
  }

  function cerrarAltaCuenta(): void {
    mostrandoAltaCuenta = false;
    claveAltaCuenta = '';
    mutacionAltaUsuario.reset();
  }

  function crearCuenta(datos: DatosAltaUsuario): void {
    // Si un envío anterior falló, se reutiliza la misma clave para que el backend
    // no cree una segunda cuenta si en realidad sí había llegado a crearla.
    if (!claveAltaCuenta) {
      claveAltaCuenta = crearClaveIdempotencia();
    }
    mutacionAltaUsuario.mutate(
      { datos, claveIdempotencia: claveAltaCuenta },
      {
        onSuccess: (usuario) => {
          mostrandoAltaCuenta = false;
          claveAltaCuenta = '';
          mensajeExito = `Cuenta creada: ${usuario.email}.`;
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
    descripcion="Revisá la documentación de conductores y vehículos, y gestioná las cuentas de la plataforma. Las colas de habilitación se actualizan solas cada 15 segundos; el listado de cuentas se actualiza al cambiar los filtros, al usar «Actualizar» o después de cada operación. Sólo las cuentas con rol administrador pueden verla: el servidor valida el permiso en cada pedido."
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
    <button
      type="button"
      role="tab"
      id="pestana-cuentas"
      aria-selected={pestana === 'cuentas'}
      aria-controls="panel-cuentas"
      tabindex={pestana === 'cuentas' ? 0 : -1}
      bind:this={botonCuentas}
      onclick={() => seleccionarPestana('cuentas')}
      onkeydown={(evento) => alPresionarTecla(evento, 'cuentas')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'cuentas'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Cuentas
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

  <div
    id="panel-cuentas"
    role="tabpanel"
    aria-labelledby="pestana-cuentas"
    tabindex="0"
    hidden={pestana !== 'cuentas'}
    class="space-y-4"
  >
    <FiltrosUsuarios
      bind:rol={rolCuentas}
      bind:estado={estadoCuentas}
      bind:buscar={buscarTexto}
      onBuscar={aplicarBusqueda}
      onLimpiar={limpiarFiltrosCuentas}
    />

    {#if mostrandoAltaCuenta}
      <FormularioAltaUsuario
        creando={mutacionAltaUsuario.isPending}
        error={mutacionAltaUsuario.error}
        onCrear={crearCuenta}
        onCancelar={cerrarAltaCuenta}
      />
    {:else}
      <div class="flex justify-end">
        <Button onclick={abrirAltaCuenta}>
          <UserPlus class="size-4" aria-hidden="true" />
          Nueva cuenta
        </Button>
      </div>
    {/if}

    <ListaUsuarios
      usuarios={listaUsuarios}
      total={totalUsuarios}
      filtros={filtrosUsuarios}
      cargando={consultaUsuarios.isPending}
      error={consultaUsuarios.error}
      actualizando={consultaUsuarios.isFetching}
      hayMas={consultaUsuarios.hasNextPage}
      cargandoMas={consultaUsuarios.isFetchingNextPage}
      errorCargarMas={consultaUsuarios.isFetchNextPageError}
      {usuarioActualId}
      cambiandoId={usuarioCambiando}
      errorCambio={mutacionEstadoUsuario.error}
      onReintentar={() => void consultaUsuarios.refetch()}
      onCargarMas={() => void consultaUsuarios.fetchNextPage()}
      onCambiarEstado={cambiarEstadoCuenta}
    />
  </div>
</div>
