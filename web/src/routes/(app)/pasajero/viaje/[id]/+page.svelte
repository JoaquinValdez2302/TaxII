<script lang="ts">
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy, untrack } from 'svelte';
  import { page } from '$app/state';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { suscribirSse, type EventoSse } from '$lib/api/sse.js';
  import { sesion } from '$lib/auth/sesion.svelte.js';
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
  import { CLAVE_HISTORIAL_VIAJES } from '$lib/features/clientes/queries.js';
  import PagoDelViaje from '$lib/features/tarifas/viaje/componentes/PagoDelViaje.svelte';
  import CompartirViaje from '$lib/features/viajes/componentes/CompartirViaje.svelte';
  import IndicadorConexion from '$lib/features/viajes/componentes/IndicadorConexion.svelte';
  import LineaTiempoViaje from '$lib/features/viajes/componentes/LineaTiempoViaje.svelte';
  import PasajerosDelViaje from '$lib/features/viajes/componentes/PasajerosDelViaje.svelte';
  import PosicionConductor from '$lib/features/viajes/componentes/PosicionConductor.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esErrorNoEncontrado,
    mensajeDeError
  } from '$lib/features/viajes/errores.js';
  import { erroresDeZod, esquemaCancelacionViaje } from '$lib/features/viajes/esquemas.js';
  import {
    ETIQUETAS_ESTADO_VIAJE,
    aplicarTransicionAlViaje,
    esEstadoTerminal,
    esViaje,
    parsearPosicionConductor,
    parsearTransicionViaje,
    posicionConductorDeSnapshot,
    type EntradaTimelineViaje
  } from '$lib/features/viajes/eventos.js';
  import {
    usarMutacionCancelarViajeCliente,
    usarMutacionEmitirCodigoVerificacion
  } from '$lib/features/viajes/mutaciones.js';
  import {
    CLAVE_PASAJEROS_VIAJE,
    CLAVE_VIAJE,
    CLAVE_VIAJE_ACTIVO,
    opcionesViaje
  } from '$lib/features/viajes/queries.js';
  import type { Posicion } from '$lib/features/ubicacion/tipos.js';
  import type { EstadoViaje, Viaje } from '$lib/features/viajes/tipos.js';

  type EstadoConexion = 'conectando' | 'en_vivo' | 'reconectando' | 'cerrado';

  const consultas = useQueryClient();
  const viajeId = $derived(page.params.id ?? '');

  const consulta = createQuery(() => ({
    ...opcionesViaje(viajeId),
    enabled: Boolean(viajeId)
  }));

  const viaje = $derived(consulta.data ?? null);

  // El bloque para compartir es sólo del pasajero principal y de los estados en los que el
  // backend todavía admite incorporaciones (VC-5). La autorización real vive en el backend.
  const esPrincipal = $derived(
    viaje !== null && sesion.usuario !== null && sesion.usuario.id === viaje.clienteUsuarioId
  );
  const admiteIncorporacion = $derived(
    viaje?.estado === 'asignado' || viaje?.estado === 'arribado'
  );

  const emitirCodigo = usarMutacionEmitirCodigoVerificacion();
  const cancelar = usarMutacionCancelarViajeCliente();

  let timeline = $state<EntradaTimelineViaje[]>([]);
  // La posición no va al caché del viaje: no es parte del viaje, es un dato efímero del flujo
  // en vivo que no se persiste ni se reproduce al reconectar (ADR 8, decisión 5).
  let posicionConductor = $state<Posicion | null>(null);
  let estadoConexion = $state<EstadoConexion>('conectando');
  let errorSse = $state('');
  let codigoVerificacion = $state<string | null>(null);
  let cancelando = $state(false);
  let motivo = $state('');
  let erroresValidacion = $state<Record<string, string>>({});
  let mensajeCancelacion = $state('');
  let controladorSse: AbortController | null = null;
  let claveCodigo = $state<string | null>(null);
  let claveCancelacion = $state<string | null>(null);

  const erroresCodigo = $derived(emitirCodigo.isError ? erroresCampoDe(emitirCodigo.error) : {});
  const errorGeneralCodigo = $derived(
    emitirCodigo.isError ? mensajeDeError(emitirCodigo.error) : ''
  );
  const erroresServidorCancelar = $derived(cancelar.isError ? erroresCampoDe(cancelar.error) : {});
  const erroresCampoCancelar = $derived({ ...erroresServidorCancelar, ...erroresValidacion });
  const errorGeneralCancelar = $derived(
    cancelar.isError && Object.keys(erroresServidorCancelar).length === 0
      ? mensajeDeError(cancelar.error)
      : ''
  );

  const CLASES_ESTADO: Record<EstadoViaje, string> = {
    asignado: 'border-sky-200 bg-sky-50 text-sky-800',
    arribado: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    en_curso: 'border-amber-200 bg-amber-50 text-amber-900',
    finalizado: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    cancelado: 'border-destructive/30 bg-destructive/10 text-destructive'
  };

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
    // Dónde está el conductor después de que el viaje terminó no le corresponde a quien ya
    // bajó del auto. El servidor tampoco lo informa; esto evita dejar el último dato visible.
    if (viaje && esEstadoTerminal(viaje.estado)) {
      posicionConductor = null;
    }
  });

  onDestroy(() => {
    controladorSse?.abort();
    codigoVerificacion = null;
  });

  function alEventoSse(evento: EventoSse<unknown>): void {
    if (evento.evento === 'snapshot') {
      if (!esViaje(evento.datos)) {
        return;
      }
      // Punto único de recuperación tras una reconexión. Se asigna incluso cuando viene
      // vacía: un snapshot sin posición significa que no hay ninguna vigente, o que el viaje
      // ya está cerrado, y entonces lo que haya en pantalla es viejo y hay que borrarlo.
      posicionConductor = posicionConductorDeSnapshot(evento.datos);
      consultas.setQueryData(CLAVE_VIAJE(viajeId), evento.datos);
      if (evento.datos.estado === 'en_curso' || esEstadoTerminal(evento.datos.estado)) {
        codigoVerificacion = null;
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

    if (
      entrada.tipo === 'viaje_iniciado' ||
      entrada.tipo === 'viaje_finalizado' ||
      entrada.tipo === 'viaje_cancelado'
    ) {
      codigoVerificacion = null;
    }

    if (esEstadoTerminal(actualizado.estado)) {
      void consultas.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
      void consultas.invalidateQueries({ queryKey: CLAVE_HISTORIAL_VIAJES });
    }
  }

  function generarCodigo(): void {
    emitirCodigo.reset();
    codigoVerificacion = null;

    // La misma clave sobrevive a un fallo de red para no emitir dos códigos.
    const clave = claveCodigo ?? crearClaveIdempotencia();
    claveCodigo = clave;

    emitirCodigo.mutate(
      { viajeId, claveIdempotencia: clave },
      {
        onSuccess: (respuesta) => {
          claveCodigo = null;
          codigoVerificacion = respuesta.codigoVerificacion;
        }
      }
    );
  }

  function abrirCancelacion(): void {
    cancelando = true;
    motivo = '';
    erroresValidacion = {};
    mensajeCancelacion = '';
    cancelar.reset();
  }

  function enviarCancelacion(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    cancelar.reset();

    const validacion = esquemaCancelacionViaje.safeParse({ motivo });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    const clave = claveCancelacion ?? crearClaveIdempotencia();
    claveCancelacion = clave;

    cancelar.mutate(
      {
        viajeId,
        datos: validacion.data,
        claveIdempotencia: clave
      },
      {
        onSuccess: (respuesta) => {
          claveCancelacion = null;
          cancelando = false;
          motivo = '';
          codigoVerificacion = null;
          mensajeCancelacion = respuesta.solicitudReabierta
            ? 'Cancelaste el viaje. La solicitud volvió a búsqueda de conductor.'
            : 'Cancelaste el viaje.';
        }
      }
    );
  }

  function resumenPunto(punto: Viaje['origen']): string {
    return punto.direccion ?? `${punto.latitud}, ${punto.longitud}`;
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    return segundos < 60 ? `${Math.round(segundos)} s` : `${Math.round(segundos / 60)} min`;
  }

  function formatearFecha(valor: string | null | undefined): string {
    if (!valor) {
      return '—';
    }
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) {
      return valor;
    }
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(fecha);
  }
</script>

<svelte:head>
  <title>Viaje · TaxII</title>
</svelte:head>

{#if !viajeId}
  <ErrorState
    titulo="Viaje no encontrado"
    mensaje="La dirección no incluye un identificador de viaje."
  />
{:else if consulta.isPending}
  <LoadingState mensaje="Cargando viaje…" descripcion="Estamos recuperando el estado del viaje." />
{:else if consulta.isError}
  <ErrorState
    titulo={esErrorNoEncontrado(consulta.error)
      ? 'No encontramos el viaje'
      : 'No pudimos cargar el viaje'}
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if viaje}
  <div class="space-y-6">
    <PageHeader
      titulo={esEstadoTerminal(viaje.estado) ? 'Detalle del viaje' : 'Viaje activo'}
      descripcion={`Viaje #${viaje.id.slice(0, 8)}`}
    >
      <IndicadorConexion estado={estadoConexion} />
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
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle class="text-lg">Resumen</CardTitle>
          <span
            class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO[
              viaje.estado
            ]}"
          >
            {ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
          </span>
        </div>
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
            <dt class="text-muted-foreground">Chofer</dt>
            <dd class="break-all font-mono text-xs">{viaje.conductorUsuarioId}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-muted-foreground">Vehículo</dt>
            <dd class="break-all font-mono text-xs">{viaje.vehiculoId}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Creado</dt>
            <dd class="font-medium">{formatearFecha(viaje.creadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Arribo</dt>
            <dd class="font-medium">{formatearFecha(viaje.arribadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Inicio</dt>
            <dd class="font-medium">{formatearFecha(viaje.iniciadoEn)}</dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Fin</dt>
            <dd class="font-medium">{formatearFecha(viaje.finalizadoEn)}</dd>
          </div>
          {#if viaje.canceladoEn}
            <div>
              <dt class="text-muted-foreground">Cancelado</dt>
              <dd class="font-medium">{formatearFecha(viaje.canceladoEn)}</dd>
            </div>
          {/if}
        </dl>
      </CardContent>
    </Card>

    <PasajerosDelViaje {viajeId} />

    {#if esPrincipal && admiteIncorporacion}
      <CompartirViaje {viajeId} />
    {/if}

    <PagoDelViaje {viajeId} estadoViaje={viaje.estado} />

    {#if !esEstadoTerminal(viaje.estado)}
      <PosicionConductor posicion={posicionConductor} origen={viaje.origen} estado={viaje.estado} />
    {/if}

    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Acciones</CardTitle>
        <CardDescription>
          Acciones disponibles para el pasajero según el estado actual.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        {#if mensajeCancelacion}
          <p
            role="status"
            class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            {mensajeCancelacion}
          </p>
        {/if}

        {#if viaje.estado === 'asignado' || viaje.estado === 'arribado'}
          <section class="space-y-3" aria-labelledby="codigo-verificacion">
            <h3 id="codigo-verificacion" class="text-sm font-semibold">Código de inicio</h3>

            {#if codigoVerificacion}
              <div
                role="status"
                class="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950"
              >
                <p class="text-sm font-medium">Código de verificación</p>
                <code class="block font-mono text-2xl font-bold tracking-[0.2em]">
                  {codigoVerificacion}
                </code>
                <p class="text-xs">
                  Se muestra una sola vez. Compartilo con el chofer únicamente al iniciar el viaje.
                  No se guarda en el navegador.
                </p>
              </div>
            {:else}
              <p class="text-sm text-muted-foreground">
                {viaje.codigoEmitido
                  ? 'El código ya fue emitido. Por seguridad no se vuelve a mostrar.'
                  : 'Generá un código y compartilo con el chofer cuando llegue.'}
              </p>
              <Button
                variant="outline"
                onclick={generarCodigo}
                disabled={emitirCodigo.isPending}
                aria-busy={emitirCodigo.isPending}
              >
                {emitirCodigo.isPending
                  ? 'Generando…'
                  : viaje.codigoEmitido
                    ? 'Generar nuevo código'
                    : 'Generar código de verificación'}
              </Button>
            {/if}

            {#if errorGeneralCodigo}
              <p
                role="alert"
                class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorGeneralCodigo}
                {#if detalleDeError(emitirCodigo.error)}
                  <span class="mt-1 block text-xs text-destructive/80">
                    {detalleDeError(emitirCodigo.error)}
                  </span>
                {/if}
              </p>
            {/if}
            {#if erroresCodigo.codigoVerificacion}
              <p class="text-sm text-destructive">{erroresCodigo.codigoVerificacion}</p>
            {/if}
          </section>

          <section class="space-y-3 border-t pt-4" aria-labelledby="cancelar-viaje">
            <h3 id="cancelar-viaje" class="text-sm font-semibold">Cancelar viaje</h3>

            {#if !cancelando}
              <p class="text-sm text-muted-foreground">
                Podés cancelar mientras el viaje no haya comenzado.
              </p>
              <Button variant="outline" onclick={abrirCancelacion}>Cancelar viaje</Button>
            {:else}
              <form
                class="space-y-3 rounded-lg border bg-muted/20 p-4"
                onsubmit={enviarCancelacion}
                novalidate
                aria-label="Cancelar viaje"
              >
                <div class="space-y-2">
                  <Label for="motivo-cancelacion-viaje">Motivo de la cancelación</Label>
                  <Textarea
                    id="motivo-cancelacion-viaje"
                    placeholder="Contanos por qué cancelás el viaje…"
                    maxlength={300}
                    bind:value={motivo}
                    disabled={cancelar.isPending}
                    aria-invalid={Boolean(erroresCampoCancelar.motivo)}
                    aria-describedby={erroresCampoCancelar.motivo
                      ? 'error-motivo-cancelacion-viaje'
                      : undefined}
                  />
                  {#if erroresCampoCancelar.motivo}
                    <p id="error-motivo-cancelacion-viaje" class="text-sm text-destructive">
                      {erroresCampoCancelar.motivo}
                    </p>
                  {:else}
                    <p class="text-xs text-muted-foreground">Entre 5 y 300 caracteres.</p>
                  {/if}
                </div>

                {#if errorGeneralCancelar}
                  <p
                    role="alert"
                    class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                  >
                    {errorGeneralCancelar}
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
          </section>
        {:else if viaje.estado === 'en_curso'}
          <p class="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            El viaje está en curso. Ya no es posible cancelarlo desde la aplicación.
          </p>
        {:else if viaje.estado === 'finalizado'}
          <div class="space-y-2">
            <p class="text-sm">El viaje terminó. Podés calificar al chofer desde tu historial.</p>
            <a
              href="/pasajero/historial"
              class="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Calificar viaje
            </a>
          </div>
        {:else if viaje.estado === 'cancelado'}
          <div class="space-y-2 text-sm">
            <p class="font-medium">El viaje fue cancelado.</p>
            {#if viaje.motivoCancelacion}
              <p class="text-muted-foreground">Motivo: {viaje.motivoCancelacion}</p>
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
