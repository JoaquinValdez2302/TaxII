<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CarFront, FileText, LoaderCircle, Pencil, Plus } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esConductorNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { ETIQUETAS_OPERATIVO } from '../estado.js';
  import { usarMutacionActualizarVehiculo, usarMutacionCrearVehiculo } from '../mutaciones.js';
  import { opcionesPerfilConductor, opcionesVehiculosConductor } from '../queries.js';
  import type { DatosVehiculo, VehiculoConductor } from '../tipos.js';
  import EstadoHabilitacionBadge from './EstadoHabilitacionBadge.svelte';
  import VehiculoFormulario from './VehiculoFormulario.svelte';

  const consulta = createQuery(() => opcionesVehiculosConductor());
  const perfil = createQuery(() => opcionesPerfilConductor());
  const crear = usarMutacionCrearVehiculo();
  const actualizar = usarMutacionActualizarVehiculo();

  let modo = $state<'cerrado' | 'crear' | 'editar'>('cerrado');
  let vehiculoEditando = $state<VehiculoConductor | null>(null);

  const vehiculos = $derived(consulta.data ?? []);
  const perfilNoExiste = $derived(
    consulta.isError &&
      esConductorNoEncontrado(consulta.error) &&
      perfil.isError &&
      esConductorNoEncontrado(perfil.error)
  );
  const errorCarga = $derived(consulta.isError && !perfilNoExiste ? consulta.error : null);
  const mutacionActiva = $derived(modo === 'editar' ? actualizar : crear);
  const guardando = $derived(modo === 'editar' ? actualizar.isPending : crear.isPending);
  const erroresServidor = $derived(
    mutacionActiva.isError ? erroresCampoDe(mutacionActiva.error) : {}
  );
  const errorGeneral = $derived(
    mutacionActiva.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(mutacionActiva.error)
      : ''
  );

  function abrirCrear(): void {
    crear.reset();
    actualizar.reset();
    vehiculoEditando = null;
    modo = 'crear';
  }

  function abrirEditar(vehiculo: VehiculoConductor): void {
    crear.reset();
    actualizar.reset();
    vehiculoEditando = vehiculo;
    modo = 'editar';
  }

  function cerrar(): void {
    modo = 'cerrado';
    vehiculoEditando = null;
  }

  function guardar(datos: DatosVehiculo): void {
    const clave = crearClaveIdempotencia();
    if (modo === 'editar' && vehiculoEditando) {
      actualizar.mutate(
        { vehiculoId: vehiculoEditando.id, datos, claveIdempotencia: clave },
        { onSuccess: cerrar }
      );
      return;
    }
    crear.mutate({ datos, claveIdempotencia: clave }, { onSuccess: cerrar });
  }
</script>

<Card>
  <CardHeader class="gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="space-y-1">
      <CardTitle class="text-lg">Mis vehículos</CardTitle>
      <CardDescription>
        Cada alta o edición requiere una nueva revisión administrativa.
      </CardDescription>
    </div>
    <Button onclick={abrirCrear} disabled={modo !== 'cerrado' || perfilNoExiste}>
      <Plus class="size-4" aria-hidden="true" />
      Agregar vehículo
    </Button>
  </CardHeader>

  <CardContent class="space-y-4">
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando vehículos…
      </p>
    {:else if perfilNoExiste}
      <EmptyState
        titulo="Primero creá tu perfil de conductor"
        descripcion="Necesitás un perfil antes de registrar vehículos."
      >
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Ir a mi perfil
        </a>
      </EmptyState>
    {:else if errorCarga}
      <ErrorState
        mensaje={mensajeDeError(errorCarga)}
        detalle={detalleDeError(errorCarga)}
        reintentando={consulta.isFetching}
        onReintentar={() => void consulta.refetch()}
      />
    {:else}
      {#if modo !== 'cerrado'}
        {#key vehiculoEditando?.id ?? 'nuevo'}
          <VehiculoFormulario
            vehiculo={vehiculoEditando}
            {guardando}
            erroresCampo={erroresServidor}
            {errorGeneral}
            onGuardar={guardar}
            onCancelar={cerrar}
          />
        {/key}
      {/if}

      {#if vehiculos.length === 0}
        <EmptyState
          titulo="Todavía no registraste vehículos"
          descripcion="Registrá tu auto o moto para iniciar la revisión administrativa."
          icono={CarFront}
        >
          <Button variant="outline" onclick={abrirCrear} disabled={crear.isPending}>
            <Plus class="size-4" aria-hidden="true" />
            Registrar el primero
          </Button>
        </EmptyState>
      {:else}
        <ul class="space-y-3" aria-label="Vehículos registrados">
          {#each vehiculos as vehiculo (vehiculo.id)}
            <li class="rounded-lg border p-4">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="font-semibold">{vehiculo.patente}</h3>
                    <EstadoHabilitacionBadge estado={vehiculo.estadoHabilitacion} />
                    <span class="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {vehiculo.tipo === 'auto' ? 'Auto' : 'Moto'}
                    </span>
                    {#if vehiculo.accesible}
                      <span class="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-900">
                        Accesible
                      </span>
                    {/if}
                  </div>
                  <p class="text-sm text-muted-foreground">
                    {vehiculo.marca}
                    {vehiculo.modelo} · {vehiculo.anio} ·
                    {vehiculo.capacidadPasajeros}
                    {vehiculo.capacidadPasajeros === 1 ? 'plaza' : 'plazas'}
                  </p>
                  {#if vehiculo.estadoHabilitacion !== 'habilitado' && vehiculo.motivoHabilitacion}
                    <p class="text-sm text-amber-800">Motivo: {vehiculo.motivoHabilitacion}</p>
                  {/if}
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onclick={() => abrirEditar(vehiculo)}
                    disabled={modo !== 'cerrado' || guardando}
                  >
                    <Pencil class="size-4" aria-hidden="true" />
                    Editar
                  </Button>
                  <a
                    href="/chofer/documentos"
                    class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <FileText class="size-4" aria-hidden="true" />
                    Documentos
                  </a>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <p class="text-xs text-muted-foreground">
        Estado operativo actual: {ETIQUETAS_OPERATIVO[
          perfil.data?.perfil.estadoOperativo ?? 'desconectado'
        ]}.
      </p>
    {/if}
  </CardContent>
</Card>
