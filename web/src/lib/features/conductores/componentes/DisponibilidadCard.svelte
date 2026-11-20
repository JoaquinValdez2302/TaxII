<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle, ShieldAlert } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esConductorNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import {
    ETIQUETAS_OPERATIVO,
    bloqueosDisponibilidad,
    estadoOperativoBloqueado,
    vehiculosAprobados
  } from '../estado.js';
  import { erroresDeZod, esquemaDisponibilidad } from '../esquemas.js';
  import { usarMutacionDisponibilidad } from '../mutaciones.js';
  import {
    opcionesDocumentosConductor,
    opcionesPerfilConductor,
    opcionesVehiculosConductor
  } from '../queries.js';

  const perfil = createQuery(() => opcionesPerfilConductor());
  const vehiculos = createQuery(() => opcionesVehiculosConductor());
  const documentos = createQuery(() => opcionesDocumentosConductor());
  const mutacion = usarMutacionDisponibilidad();

  let conectado = $state(false);
  let disponible = $state(false);
  let vehiculoId = $state('');
  let sincronizadoDesde = $state<string | null>(null);
  let erroresValidacion = $state<Record<string, string>>({});

  const perfilData = $derived(perfil.data?.perfil ?? null);
  const usuarioEstado = $derived(perfil.data?.usuario.estado ?? 'activo');
  const listaVehiculos = $derived(vehiculos.data ?? []);
  const aprobados = $derived(vehiculosAprobados(listaVehiculos));
  const listaDocumentos = $derived(documentos.data ?? []);
  const datosListos = $derived(vehiculos.isSuccess && documentos.isSuccess);
  const perfilNoExiste = $derived(perfil.isError && esConductorNoEncontrado(perfil.error));
  const errorCarga = $derived(
    perfil.isError && !perfilNoExiste
      ? perfil.error
      : perfil.isSuccess && (vehiculos.isError || documentos.isError)
        ? (vehiculos.error ?? documentos.error)
        : null
  );
  const ocupado = $derived(
    perfilData ? estadoOperativoBloqueado(perfilData.estadoOperativo) : false
  );
  const bloqueos = $derived(
    perfilData && datosListos
      ? bloqueosDisponibilidad({
          usuarioEstado,
          perfil: perfilData,
          vehiculos: listaVehiculos,
          documentos: listaDocumentos,
          vehiculoId: vehiculoId || null
        })
      : []
  );
  const puedeDisponible = $derived(conectado && !ocupado && datosListos && bloqueos.length === 0);

  $effect(() => {
    const actual = perfilData;
    if (!actual || actual.actualizadoEn === sincronizadoDesde) {
      return;
    }
    conectado = actual.estadoOperativo !== 'desconectado';
    disponible = actual.estadoOperativo === 'disponible';
    const preferido = actual.vehiculoActivoId;
    vehiculoId = aprobados.some((vehiculo) => vehiculo.id === preferido)
      ? (preferido ?? '')
      : (aprobados[0]?.id ?? '');
    sincronizadoDesde = actual.actualizadoEn;
  });

  $effect(() => {
    if (vehiculoId && aprobados.some((vehiculo) => vehiculo.id === vehiculoId)) {
      return;
    }
    const preferido = perfilData?.vehiculoActivoId;
    vehiculoId = aprobados.some((vehiculo) => vehiculo.id === preferido)
      ? (preferido ?? '')
      : (aprobados[0]?.id ?? '');
  });

  const erroresServidor = $derived(mutacion.isError ? erroresCampoDe(mutacion.error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const errorGeneral = $derived(
    mutacion.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(mutacion.error)
      : ''
  );

  function cambiarConexion(evento: Event): void {
    conectado = (evento.currentTarget as HTMLInputElement).checked;
    if (!conectado) {
      disponible = false;
    }
  }

  function guardar(): void {
    erroresValidacion = {};
    mutacion.reset();

    const validacion = esquemaDisponibilidad.safeParse({
      conectado,
      disponible: conectado ? disponible : false,
      vehiculoId
    });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    mutacion.mutate({
      datos: validacion.data,
      claveIdempotencia: crearClaveIdempotencia()
    });
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Disponibilidad</CardTitle>
    <CardDescription>
      Conectate y elegí un vehículo habilitado para recibir ofertas de viaje.
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-5">
    {#if perfil.isPending || vehiculos.isPending || documentos.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando disponibilidad…
      </p>
    {:else if perfilNoExiste}
      <div
        class="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
      >
        <p class="font-medium">Todavía no tenés perfil de conductor.</p>
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Crear mi perfil
        </a>
      </div>
    {:else if errorCarga}
      <ErrorState
        mensaje={mensajeDeError(errorCarga)}
        detalle={detalleDeError(errorCarga)}
        reintentando={perfil.isFetching || vehiculos.isFetching || documentos.isFetching}
        onReintentar={() => {
          void perfil.refetch();
          void vehiculos.refetch();
          void documentos.refetch();
        }}
      />
    {:else if perfilData}
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <span class="text-muted-foreground">Estado operativo:</span>
        <span class="rounded-full border px-2.5 py-0.5 text-xs font-semibold">
          {ETIQUETAS_OPERATIVO[perfilData.estadoOperativo]}
        </span>
      </div>

      {#if ocupado}
        <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Estás {ETIQUETAS_OPERATIVO[perfilData.estadoOperativo].toLowerCase()}. No podés cambiar la
          disponibilidad mientras tengas una reserva o un viaje activo.
        </p>
      {/if}

      {#if bloqueos.length > 0}
        <div
          id="bloqueos-disponibilidad"
          class="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <ShieldAlert class="size-4" aria-hidden="true" />
            Requisitos pendientes para estar disponible
          </p>
          <ul class="mt-2 list-disc space-y-1 pl-5">
            {#each bloqueos as bloqueo (bloqueo.codigo + bloqueo.mensaje)}
              <li>{bloqueo.mensaje}</li>
            {/each}
          </ul>
          <p class="mt-2 text-xs">
            Podés conectarte, pero un administrador debe habilitar tu perfil y tus vehículos.
          </p>
        </div>
      {/if}

      {#if mutacion.isSuccess}
        <p
          role="status"
          class="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
        >
          <CircleCheck class="size-4" aria-hidden="true" />
          Disponibilidad actualizada.
        </p>
      {/if}

      {#if errorGeneral}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorGeneral}
          {#if detalleDeError(mutacion.error)}
            <span class="mt-1 block text-xs text-destructive/80">
              {detalleDeError(mutacion.error)}
            </span>
          {/if}
        </p>
      {/if}

      <div class="space-y-4">
        <label class="flex items-start gap-3 rounded-lg border p-4 text-sm">
          <input
            type="checkbox"
            class="mt-0.5 size-4 rounded border-input accent-primary"
            checked={conectado}
            onchange={cambiarConexion}
            disabled={ocupado || mutacion.isPending}
          />
          <span>
            <span class="font-medium">Conectado</span>
            <span class="block text-muted-foreground">
              Recibís la sesión de trabajo en la plataforma aunque no estés disponible.
            </span>
          </span>
        </label>

        <label class="flex items-start gap-3 rounded-lg border p-4 text-sm">
          <input
            type="checkbox"
            class="mt-0.5 size-4 rounded border-input accent-primary"
            bind:checked={disponible}
            disabled={!conectado || !puedeDisponible || ocupado || mutacion.isPending}
            aria-describedby={!puedeDisponible ? 'bloqueos-disponibilidad' : undefined}
          />
          <span>
            <span class="font-medium">Disponible para viajes</span>
            <span class="block text-muted-foreground">
              Requiere perfil habilitado, vehículo aprobado y documentos vigentes.
            </span>
          </span>
        </label>

        <div class="space-y-2">
          <Label for="vehiculo-disponibilidad">Vehículo para disponibilidad</Label>
          <Select
            id="vehiculo-disponibilidad"
            bind:value={vehiculoId}
            disabled={ocupado || aprobados.length === 0 || mutacion.isPending}
          >
            {#if aprobados.length === 0}
              <option value="">Sin vehículos habilitados</option>
            {:else}
              {#each aprobados as vehiculo (vehiculo.id)}
                <option value={vehiculo.id}>
                  {vehiculo.patente} · {vehiculo.marca}
                  {vehiculo.modelo}
                </option>
              {/each}
            {/if}
          </Select>
          {#if erroresCampo.vehiculoId}
            <p class="text-sm text-destructive">{erroresCampo.vehiculoId}</p>
          {/if}
        </div>

        {#if erroresCampo.disponible}
          <p class="text-sm text-destructive">{erroresCampo.disponible}</p>
        {/if}

        <Button
          type="button"
          onclick={guardar}
          disabled={ocupado || mutacion.isPending || (disponible && !puedeDisponible)}
          aria-busy={mutacion.isPending}
        >
          {#if mutacion.isPending}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Guardando…
          {:else}
            Guardar disponibilidad
          {/if}
        </Button>
      </div>
    {/if}
  </CardContent>
</Card>
