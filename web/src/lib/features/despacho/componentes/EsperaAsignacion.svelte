<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle, MapPin, Route } from '@lucide/svelte';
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
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esErrorNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { erroresDeZod, esquemaCancelacionSolicitud } from '../esquemas.js';
  import { usarMutacionCancelarSolicitud } from '../mutaciones.js';
  import { opcionesSolicitud } from '../queries.js';
  import { opcionesViajeActivo } from '$lib/features/viajes/queries.js';
  import type { EstadoSolicitud, PuntoDespacho, SolicitudDespacho } from '../tipos.js';

  type Props = {
    solicitudId: string;
    ofertasIniciales?: number | null;
    intervaloMs?: number;
    onReiniciar: () => void;
  };

  let { solicitudId, ofertasIniciales = null, intervaloMs = 2500, onReiniciar }: Props = $props();

  const consulta = createQuery(() => ({
    ...opcionesSolicitud(solicitudId),
    refetchInterval: (query) => (query.state.data?.estado === 'buscando' ? intervaloMs : false)
  }));

  const activo = createQuery(() => ({
    ...opcionesViajeActivo(),
    enabled: consulta.data?.estado === 'asignada'
  }));

  const cancelar = usarMutacionCancelarSolicitud();

  let cancelando = $state(false);
  let motivo = $state('');
  let erroresValidacion = $state<Record<string, string>>({});
  let claveCancelacion = $state<string | null>(null);

  const ETIQUETAS_ESTADO: Record<EstadoSolicitud, string> = {
    buscando: 'Buscando conductor',
    asignada: 'Conductor asignado',
    cancelada: 'Cancelada',
    sin_conductores: 'Sin conductores',
    completada: 'Viaje finalizado'
  };

  const CLASES_ESTADO: Record<EstadoSolicitud, string> = {
    buscando: 'border-sky-200 bg-sky-50 text-sky-800',
    asignada: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    cancelada: 'border-muted bg-muted text-muted-foreground',
    sin_conductores: 'border-amber-200 bg-amber-50 text-amber-900',
    completada: 'border-indigo-200 bg-indigo-50 text-indigo-800'
  };

  const erroresServidor = $derived(cancelar.isError ? erroresCampoDe(cancelar.error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const errorGeneral = $derived(
    cancelar.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(cancelar.error)
      : ''
  );

  function resumenPunto(punto: PuntoDespacho): string {
    return punto.direccion ?? `${punto.latitud}, ${punto.longitud}`;
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    return segundos < 60 ? `${Math.round(segundos)} s` : `${Math.round(segundos / 60)} min`;
  }

  function cancelarSolicitud(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    cancelar.reset();

    const validacion = esquemaCancelacionSolicitud.safeParse({ motivo });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    // Reutiliza la clave ante un fallo de red para no cancelar dos veces.
    const clave = claveCancelacion ?? crearClaveIdempotencia();
    claveCancelacion = clave;

    cancelar.mutate(
      {
        solicitudId,
        datos: validacion.data,
        claveIdempotencia: clave
      },
      {
        onSuccess: () => {
          claveCancelacion = null;
          cancelando = false;
          motivo = '';
        }
      }
    );
  }

  // Terminal es el complemento de los estados activos (`buscando` y `asignada`), igual que
  // `ESTADOS_SOLICITUD_ACTIVOS` en el dominio. Enumerar los terminales uno por uno dejó afuera
  // a `completada` cuando M6 empezó a cerrar las solicitudes al terminar el viaje, y el
  // pasajero se quedaba sin el botón para pedir otro. Con el complemento, un estado terminal
  // nuevo queda cubierto solo.
  function estadoTerminal(solicitud: SolicitudDespacho): boolean {
    return solicitud.estado !== 'buscando' && solicitud.estado !== 'asignada';
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Estado de tu solicitud</CardTitle>
    <CardDescription>
      Consultamos el estado cada pocos segundos mientras buscamos un conductor.
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-5">
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Consultando tu solicitud…
      </p>
    {:else if consulta.isError}
      <ErrorState
        titulo={esErrorNoEncontrado(consulta.error)
          ? 'No encontramos tu solicitud'
          : 'No pudimos consultar tu solicitud'}
        mensaje={mensajeDeError(consulta.error)}
        detalle={detalleDeError(consulta.error)}
        reintentando={consulta.isFetching}
        onReintentar={() => void consulta.refetch()}
      />
    {:else if consulta.data}
      {@const solicitud = consulta.data}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <span
          class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO[
            solicitud.estado
          ]}"
        >
          {ETIQUETAS_ESTADO[solicitud.estado]}
        </span>
        <span class="font-mono text-xs text-muted-foreground">#{solicitud.id.slice(0, 8)}</span>
      </div>

      <div class="rounded-lg border bg-muted/30 p-4 text-sm">
        <p class="font-medium">
          {resumenPunto(solicitud.origen)}
          <span class="text-muted-foreground" aria-hidden="true">→</span>
          <span class="sr-only">hacia</span>
          {resumenPunto(solicitud.destino)}
        </p>
        <p class="mt-1 text-muted-foreground">
          {formatearDistancia(solicitud.estimacion.distanciaMetros)} ·
          {formatearDuracion(solicitud.estimacion.duracionSegundos)}
        </p>
      </div>

      {#if solicitud.estado === 'buscando'}
        <div
          role="status"
          class="flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"
        >
          <LoaderCircle class="mt-0.5 size-5 shrink-0 animate-spin" aria-hidden="true" />
          <div class="space-y-1">
            <p class="font-medium">Buscando un conductor…</p>
            <p>
              Estamos avisando a conductores cercanos. Esta pantalla se actualiza automáticamente.
            </p>
            {#if ofertasIniciales !== null && ofertasIniciales > 0}
              <p class="text-xs text-sky-800">
                Se notificaron {ofertasIniciales}
                {ofertasIniciales === 1 ? 'conductor' : 'conductores'} en la primera ronda.
              </p>
            {/if}
          </div>
        </div>

        {#if !cancelando}
          <Button variant="outline" onclick={() => (cancelando = true)}>Cancelar solicitud</Button>
        {:else}
          <form
            class="space-y-3 rounded-lg border bg-muted/20 p-4"
            onsubmit={cancelarSolicitud}
            novalidate
            aria-label="Cancelar solicitud"
          >
            <div class="space-y-2">
              <Label for="motivo-cancelacion">Motivo de la cancelación</Label>
              <Textarea
                id="motivo-cancelacion"
                placeholder="Contanos por qué cancelás la búsqueda…"
                maxlength={300}
                bind:value={motivo}
                disabled={cancelar.isPending}
                aria-invalid={Boolean(erroresCampo.motivo)}
                aria-describedby={erroresCampo.motivo ? 'error-motivo-cancelacion' : undefined}
              />
              {#if erroresCampo.motivo}
                <p id="error-motivo-cancelacion" class="text-sm text-destructive">
                  {erroresCampo.motivo}
                </p>
              {:else}
                <p class="text-xs text-muted-foreground">Entre 5 y 300 caracteres.</p>
              {/if}
            </div>

            {#if errorGeneral}
              <p
                role="alert"
                class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorGeneral}
              </p>
            {/if}

            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="destructive"
                disabled={cancelar.isPending}
                aria-busy={cancelar.isPending}
              >
                {cancelar.isPending ? 'Cancelando…' : 'Confirmar cancelación'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onclick={() => {
                  cancelando = false;
                  erroresValidacion = {};
                }}
                disabled={cancelar.isPending}
              >
                Volver
              </Button>
            </div>
          </form>
        {/if}
      {:else if solicitud.estado === 'asignada'}
        <div
          role="status"
          class="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <CircleCheck class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-medium">¡Conductor asignado!</p>
            <p>Ya podés continuar en la pantalla del viaje activo.</p>
          </div>
        </div>

        {#if activo.isPending}
          <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Recuperando tu viaje activo…
          </p>
        {:else if activo.isError}
          <ErrorState
            titulo="No pudimos recuperar el viaje activo"
            mensaje={mensajeDeError(activo.error)}
            detalle={detalleDeError(activo.error)}
            reintentando={activo.isFetching}
            onReintentar={() => void activo.refetch()}
          />
        {:else if activo.data}
          <div class="space-y-3 rounded-lg border p-4">
            <dl class="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt class="text-muted-foreground">Chofer</dt>
                <dd class="break-all font-mono text-xs">{activo.data.conductorUsuarioId}</dd>
              </div>
              <div>
                <dt class="text-muted-foreground">Vehículo</dt>
                <dd class="break-all font-mono text-xs">{activo.data.vehiculoId}</dd>
              </div>
            </dl>
            <a
              href={`/pasajero/viaje/${activo.data.id}`}
              class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Route class="size-4" aria-hidden="true" />
              Ir al viaje activo
            </a>
          </div>
        {:else}
          <div
            class="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <p>El conductor fue asignado, pero el viaje activo todavía no está disponible.</p>
            <Button
              variant="outline"
              size="sm"
              onclick={() => void activo.refetch()}
              disabled={activo.isFetching}
            >
              Actualizar
            </Button>
          </div>
        {/if}
      {:else if solicitud.estado === 'sin_conductores'}
        <div
          class="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p class="font-medium">No encontramos conductores disponibles.</p>
          {#if solicitud.motivoCierre}
            <p>{solicitud.motivoCierre}</p>
          {:else}
            <p>La búsqueda terminó sin una asignación. Podés intentarlo de nuevo.</p>
          {/if}
        </div>
      {:else if solicitud.estado === 'cancelada'}
        <div class="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
          <p class="font-medium">La solicitud fue cancelada.</p>
          {#if solicitud.motivoCierre}
            <p class="text-muted-foreground">Motivo: {solicitud.motivoCierre}</p>
          {:else}
            <p class="text-muted-foreground">Ya no se está buscando un conductor.</p>
          {/if}
        </div>
      {:else if solicitud.estado === 'completada'}
        <div class="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
          <p class="font-medium">El viaje terminó.</p>
          <p class="text-muted-foreground">Podés ver el detalle en tu historial de viajes.</p>
        </div>
      {/if}

      {#if estadoTerminal(solicitud)}
        <Button variant="outline" onclick={onReiniciar}>
          <MapPin class="size-4" aria-hidden="true" />
          Pedir otro viaje
        </Button>
      {/if}
    {/if}
  </CardContent>
</Card>
