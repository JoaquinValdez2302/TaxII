<script lang="ts">
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy, untrack } from 'svelte';
  import { page } from '$app/state';
  import { ArrowLeft } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { suscribirSse, type EventoSse } from '$lib/api/sse.js';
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
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import BadgeEstado from '$lib/features/operador/componentes/BadgeEstado.svelte';
  import { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE } from '$lib/features/operador/estado.js';
  import { formatearFecha, idCorto, resumenPunto } from '$lib/features/operador/formato.js';
  import { CLAVE_OPERADOR } from '$lib/features/operador/queries.js';
  import IndicadorConexion from '$lib/features/viajes/componentes/IndicadorConexion.svelte';
  import LineaTiempoViaje from '$lib/features/viajes/componentes/LineaTiempoViaje.svelte';
  import PosicionConductor from '$lib/features/viajes/componentes/PosicionConductor.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esErrorNoEncontrado,
    esErrorProhibido,
    mensajeDeError
  } from '$lib/features/viajes/errores.js';
  import { erroresDeZod, esquemaCancelacionViaje } from '$lib/features/viajes/esquemas.js';
  import {
    aplicarTransicionAlViaje,
    esEstadoTerminal,
    esViaje,
    parsearPosicionConductor,
    parsearTransicionViaje,
    posicionConductorDeSnapshot,
    type EntradaTimelineViaje
  } from '$lib/features/viajes/eventos.js';
  import { usarMutacionCancelarViajeOperador } from '$lib/features/viajes/mutaciones.js';
  import {
    CLAVE_PASAJEROS_VIAJE,
    CLAVE_VIAJE,
    opcionesViaje
  } from '$lib/features/viajes/queries.js';
  import type { Posicion } from '$lib/features/ubicacion/tipos.js';
  import type { Viaje } from '$lib/features/viajes/tipos.js';

  type EstadoConexion = 'conectando' | 'en_vivo' | 'reconectando' | 'cerrado';

  const consultas = useQueryClient();
  const viajeId = $derived(page.params.id ?? '');

  const consulta = createQuery(() => ({
    ...opcionesViaje(viajeId),
    enabled: Boolean(viajeId)
  }));

  const viaje = $derived(consulta.data ?? null);
  const cancelacion = usarMutacionCancelarViajeOperador();

  // La operación puede cancelar los tres estados activos, incluido `en_curso`.
  const puedeCancelar = $derived(
    viaje !== null &&
      (viaje.estado === 'asignado' || viaje.estado === 'arribado' || viaje.estado === 'en_curso')
  );

  let timeline = $state<EntradaTimelineViaje[]>([]);
  // La posición es efímera: no forma parte del viaje ni se guarda en el caché (ADR 8).
  let posicionConductor = $state<Posicion | null>(null);
  let estadoConexion = $state<EstadoConexion>('conectando');
  let errorSse = $state('');
  let controladorSse: AbortController | null = null;

  let motivo = $state('');
  let erroresValidacion = $state<Record<string, string>>({});
  let mensajeCancelacion = $state('');
  let claveCancelacion = $state<string | null>(null);

  const erroresServidor = $derived(cancelacion.isError ? erroresCampoDe(cancelacion.error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const errorGeneral = $derived(
    cancelacion.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(cancelacion.error)
      : ''
  );

  $effect(() => {
    if (!consulta.isSuccess || !viajeId) {
      return;
    }

    const estadoInicial = untrack(() => consulta.data?.estado);
    if (estadoInicial && esEstadoTerminal(estadoInicial)) {
      estadoConexion = 'cerrado';
      return;
    }

    const controlador = new AbortController();
    controladorSse = controlador;
    estadoConexion = 'conectando';
    errorSse = '';

    void suscribirSse<unknown>(`/viajes/${encodeURIComponent(viajeId)}/eventos`, {
      signal: controlador.signal,
      onEvento: alEventoSse,
      onConectado: () => {
        if (!controlador.signal.aborted) {
          estadoConexion = 'en_vivo';
          errorSse = '';
        }
      },
      onReconectando: () => {
        if (!controlador.signal.aborted) {
          estadoConexion = 'reconectando';
        }
      },
      onError: (error) => {
        if (!controlador.signal.aborted) {
          errorSse = mensajeDeError(error, 'Se perdió la conexión en tiempo real.');
        }
      },
      onCerrado: () => {
        if (!controlador.signal.aborted) {
          estadoConexion = 'cerrado';
        }
      }
    });

    return () => {
      controlador.abort();
      if (controladorSse === controlador) {
        controladorSse = null;
      }
      estadoConexion = 'cerrado';
    };
  });

  $effect(() => {
    if (viaje && esEstadoTerminal(viaje.estado) && controladorSse) {
      controladorSse.abort();
      controladorSse = null;
      estadoConexion = 'cerrado';
    }
  });

  $effect(() => {
    // Un viaje cerrado no tiene posición vigente: no dejamos el último dato en pantalla.
    if (viaje && esEstadoTerminal(viaje.estado)) {
      posicionConductor = null;
    }
  });

  onDestroy(() => {
    controladorSse?.abort();
  });

  function alEventoSse(evento: EventoSse<unknown>): void {
    if (evento.evento === 'snapshot') {
      if (!esViaje(evento.datos)) {
        return;
      }
      // El snapshot es el único punto de recuperación de la posición tras reconectar.
      posicionConductor = posicionConductorDeSnapshot(evento.datos);
      consultas.setQueryData(CLAVE_VIAJE(viajeId), evento.datos);
      if (esEstadoTerminal(evento.datos.estado)) {
        void consultas.invalidateQueries({ queryKey: CLAVE_OPERADOR });
      }
      return;
    }

    const posicion = parsearPosicionConductor(evento);
    if (posicion) {
      posicionConductor = posicion;
      return;
    }

    const entrada = parsearTransicionViaje(evento);
    if (!entrada) {
      return;
    }

    const actual = consultas.getQueryData<Viaje>(CLAVE_VIAJE(viajeId));
    if (!actual || esEstadoTerminal(actual.estado)) {
      return;
    }

    const actualizado = aplicarTransicionAlViaje(actual, entrada);
    consultas.setQueryData(CLAVE_VIAJE(viajeId), actualizado);

    if (!timeline.some((item) => item.secuencia === entrada.secuencia)) {
      timeline = [...timeline, entrada];
    }

    // Un acompañante que se suma cambia el reparto del precio y la lista de participantes,
    // que son dos consultas distintas de la del viaje. Sin esto, la pantalla seguía mostrando
    // al viaje con un solo pasajero hasta que alguien recargaba.
    if (entrada.tipo === 'pasajero_incorporado') {
      void consultas.invalidateQueries({ queryKey: CLAVE_PASAJEROS_VIAJE(viajeId) });
    }

    if (esEstadoTerminal(actualizado.estado)) {
      void consultas.invalidateQueries({ queryKey: CLAVE_OPERADOR });
    }
  }

  function enviarCancelacion(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    mensajeCancelacion = '';
    cancelacion.reset();

    const validacion = esquemaCancelacionViaje.safeParse({ motivo });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    // La misma clave sobrevive a un intento fallido para no duplicar la cancelación.
    const clave = claveCancelacion ?? crearClaveIdempotencia();
    claveCancelacion = clave;

    cancelacion.mutate(
      { viajeId, datos: validacion.data, claveIdempotencia: clave },
      {
        onSuccess: (respuesta) => {
          claveCancelacion = null;
          motivo = '';
          mensajeCancelacion = respuesta.solicitudReabierta
            ? 'Cancelaste el viaje desde operación. La solicitud volvió a búsqueda de conductor.'
            : 'Cancelaste el viaje desde operación. La solicitud quedó cerrada.';
        }
      }
    );
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    return segundos < 60 ? `${Math.round(segundos)} s` : `${Math.round(segundos / 60)} min`;
  }

  function fecha(valor: string | null | undefined): string {
    return valor ? formatearFecha(valor) : '—';
  }

  function textoCanceladoPor(valor: Viaje['canceladoPor']): string {
    switch (valor) {
      case 'cliente':
        return 'El pasajero canceló el viaje.';
      case 'conductor':
        return 'El conductor canceló el viaje.';
      case 'operador':
        return 'Operaciones canceló el viaje.';
      default:
        return 'El viaje fue cancelado.';
    }
  }
</script>

<svelte:head>
  <title>Viaje en operación · TaxII</title>
</svelte:head>

{#if !viajeId}
  <ErrorState
    titulo="Viaje no encontrado"
    mensaje="La dirección no incluye un identificador de viaje."
  />
{:else if consulta.isPending}
  <LoadingState
    mensaje="Cargando viaje…"
    descripcion="Estamos recuperando el estado del viaje y sus eventos en tiempo real."
  />
{:else if consulta.isError}
  <ErrorState
    titulo={esErrorNoEncontrado(consulta.error)
      ? 'No encontramos el viaje'
      : esErrorProhibido(consulta.error)
        ? 'No tenés acceso a este viaje'
        : 'No pudimos cargar el viaje'}
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if viaje}
  <div class="space-y-6">
    <PageHeader
      titulo={`Viaje #${idCorto(viaje.id)}`}
      descripcion="Seguimiento operativo del viaje en tiempo real y cancelación asistida."
    >
      <BadgeEstado
        etiqueta={ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
        clase={CLASES_ESTADO_VIAJE[viaje.estado]}
      />
      <IndicadorConexion estado={estadoConexion} />
      <a
        href="/operador"
        class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowLeft class="size-4" aria-hidden="true" />
        Volver a operación
      </a>
    </PageHeader>

    {#if errorSse}
      <p
        role="alert"
        class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        {errorSse}
      </p>
    {/if}

    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Resumen</CardTitle>
        <CardDescription>
          {resumenPunto(viaje.origen)}
          <span aria-hidden="true">→</span>
          <span class="sr-only">hacia</span>
          {resumenPunto(viaje.destino)}
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-muted-foreground">Estimación</dt>
            <dd class="font-medium">
              {formatearDistancia(viaje.estimacion.distanciaMetros)} ·
              {formatearDuracion(viaje.estimacion.duracionSegundos)}
            </dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Recorrido real</dt>
            <dd class="font-medium">
              {#if viaje.recorrido}
                {formatearDistancia(viaje.recorrido.distanciaMetros)} ·
                {formatearDuracion(viaje.recorrido.duracionSegundos)}
              {:else}
                Todavía no informado
              {/if}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-muted-foreground">Cliente</dt>
            <dd class="break-all font-mono text-xs" title={viaje.clienteUsuarioId}>
              {idCorto(viaje.clienteUsuarioId)}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-muted-foreground">Conductor</dt>
            <dd class="break-all font-mono text-xs" title={viaje.conductorUsuarioId}>
              {idCorto(viaje.conductorUsuarioId)}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-muted-foreground">Vehículo</dt>
            <dd class="break-all font-mono text-xs" title={viaje.vehiculoId}>
              {idCorto(viaje.vehiculoId)}
            </dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Capacidad</dt>
            <dd class="font-medium">
              {viaje.capacidadPasajeros} plazas (incluye al pasajero principal)
            </dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Creado</dt>
            <dd class="font-medium">{fecha(viaje.creadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Arribo</dt>
            <dd class="font-medium">{fecha(viaje.arribadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Inicio</dt>
            <dd class="font-medium">{fecha(viaje.iniciadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Fin</dt>
            <dd class="font-medium">{fecha(viaje.finalizadoEn)}</dd>
          </div>
          {#if viaje.canceladoEn}
            <div>
              <dt class="text-muted-foreground">Cancelado</dt>
              <dd class="font-medium">{fecha(viaje.canceladoEn)}</dd>
            </div>
          {/if}
        </dl>

        {#if viaje.codigoEmitido || viaje.inicioBloqueado}
          <ul class="flex flex-wrap gap-2" aria-label="Indicadores del viaje">
            {#if viaje.codigoEmitido}
              <li
                class="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800"
              >
                Código emitido
              </li>
            {/if}
            {#if viaje.inicioBloqueado}
              <li
                class="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
              >
                Inicio bloqueado
              </li>
            {/if}
          </ul>
        {/if}

        {#if viaje.recorrido?.observaciones}
          <p class="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <span class="font-medium">Observaciones: </span>{viaje.recorrido.observaciones}
          </p>
        {/if}
      </CardContent>
    </Card>

    {#if posicionConductor && !esEstadoTerminal(viaje.estado)}
      <PosicionConductor posicion={posicionConductor} origen={viaje.origen} estado={viaje.estado} />
    {/if}

    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Acciones de operación</CardTitle>
        <CardDescription>
          La cancelación asistida es la única acción disponible en este detalle.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        {#if puedeCancelar}
          <section class="space-y-3" aria-labelledby="cancelar-viaje-operador">
            <h3 id="cancelar-viaje-operador" class="text-sm font-semibold">Cancelar viaje</h3>
            <p class="text-sm text-muted-foreground">
              La cancelación de operación cierra la solicitud, no genera cargo al pasajero y es la
              única admitida con el viaje en curso.
            </p>

            <form
              class="space-y-3"
              onsubmit={enviarCancelacion}
              novalidate
              aria-label="Cancelar viaje desde operación"
            >
              <div class="space-y-2">
                <Label for="motivo-cancelacion-operador">Motivo de la cancelación</Label>
                <Textarea
                  id="motivo-cancelacion-operador"
                  placeholder="Explicá por qué operaciones cancela el viaje…"
                  maxlength={300}
                  bind:value={motivo}
                  disabled={cancelacion.isPending}
                  aria-invalid={Boolean(erroresCampo.motivo)}
                  aria-describedby={erroresCampo.motivo
                    ? 'error-motivo-cancelacion-operador'
                    : undefined}
                />
                {#if erroresCampo.motivo}
                  <p id="error-motivo-cancelacion-operador" class="text-sm text-destructive">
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
                  {#if detalleDeError(cancelacion.error)}
                    <span class="mt-1 block text-xs text-destructive/80">
                      {detalleDeError(cancelacion.error)}
                    </span>
                  {/if}
                </p>
              {/if}

              <Button
                type="submit"
                variant="destructive"
                disabled={cancelacion.isPending}
                aria-busy={cancelacion.isPending}
              >
                {cancelacion.isPending ? 'Cancelando…' : 'Confirmar cancelación'}
              </Button>
            </form>
          </section>
        {:else if viaje.estado === 'finalizado'}
          <div class="space-y-2 text-sm">
            <p class="font-medium">El viaje está finalizado y no admite más acciones.</p>
            <p class="text-muted-foreground">
              El detalle queda disponible como registro de la operación.
            </p>
          </div>
        {:else if viaje.estado === 'cancelado'}
          <div class="space-y-2 text-sm">
            <p class="font-medium">{textoCanceladoPor(viaje.canceladoPor)}</p>
            {#if viaje.motivoCancelacion}
              <p class="text-muted-foreground">Motivo: {viaje.motivoCancelacion}</p>
            {/if}
            {#if mensajeCancelacion}
              <p
                role="status"
                class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900"
              >
                {mensajeCancelacion}
              </p>
            {/if}
            {#if viaje.cargoCancelacion?.aplica}
              <div class="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p class="font-medium">Cargo por cancelación (simulado)</p>
                <p>
                  {viaje.cargoCancelacion.moneda ?? 'ARS'}
                  {viaje.cargoCancelacion.importe.toFixed(2)}
                </p>
                <p class="text-xs">
                  Origen: {viaje.cargoCancelacion.origen ?? 'tarifas-simulado'}. El importe no
                  proviene de una pasarela de pagos real.
                </p>
              </div>
            {/if}
          </div>
        {/if}
      </CardContent>
    </Card>

    <LineaTiempoViaje eventos={timeline} />
  </div>
{/if}
