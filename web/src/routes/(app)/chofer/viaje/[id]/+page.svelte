<script lang="ts">
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy, untrack } from 'svelte';
  import { page } from '$app/state';
  import { MapPin, Route } from '@lucide/svelte';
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
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import { CLAVE_HISTORIAL_VIAJES } from '$lib/features/clientes/queries.js';
  import { CLAVE_PERFIL_CONDUCTOR } from '$lib/features/conductores/queries.js';
  import { CLAVE_OFERTAS_CONDUCTOR } from '$lib/features/despacho/queries.js';
  import IndicadorConexion from '$lib/features/viajes/componentes/IndicadorConexion.svelte';
  import LineaTiempoViaje from '$lib/features/viajes/componentes/LineaTiempoViaje.svelte';
  import { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE } from '$lib/features/viajes/estado.js';
  import {
    detalleDeError,
    erroresCampoDe,
    esErrorNoEncontrado,
    esErrorProhibido,
    mensajeDeAccionViaje,
    mensajeDeError
  } from '$lib/features/viajes/errores.js';
  import {
    erroresDeZod,
    esquemaCancelacionViaje,
    esquemaFinalizacionViaje,
    esquemaInicioViaje
  } from '$lib/features/viajes/esquemas.js';
  import {
    aplicarTransicionAlViaje,
    esEstadoTerminal,
    esViaje,
    parsearTransicionViaje,
    type EntradaTimelineViaje
  } from '$lib/features/viajes/eventos.js';
  import {
    usarMutacionArribo,
    usarMutacionCancelarViajeConductor,
    usarMutacionFinalizarViaje,
    usarMutacionIniciarViaje
  } from '$lib/features/viajes/mutaciones.js';
  import {
    CLAVE_PASAJEROS_VIAJE,
    CLAVE_VIAJE,
    CLAVE_VIAJE_ACTIVO,
    opcionesViaje
  } from '$lib/features/viajes/queries.js';
  import type { DatosFinalizacionViaje, Viaje } from '$lib/features/viajes/tipos.js';

  type EstadoConexion = 'conectando' | 'en_vivo' | 'reconectando' | 'cerrado';

  const consultas = useQueryClient();
  const viajeId = $derived(page.params.id ?? '');

  const consulta = createQuery(() => ({
    ...opcionesViaje(viajeId),
    enabled: Boolean(viajeId)
  }));

  const viaje = $derived(consulta.data ?? null);

  const arribo = usarMutacionArribo();
  const inicio = usarMutacionIniciarViaje();
  const finalizacion = usarMutacionFinalizarViaje();
  const cancelacion = usarMutacionCancelarViajeConductor();

  let timeline = $state<EntradaTimelineViaje[]>([]);
  let estadoConexion = $state<EstadoConexion>('conectando');
  let errorSse = $state('');
  let controladorSse: AbortController | null = null;

  let codigo = $state('');
  let erroresValidacionInicio = $state<Record<string, string>>({});
  let distancia = $state('');
  let duracion = $state('');
  let observaciones = $state('');
  let erroresValidacionFinalizacion = $state<Record<string, string>>({});
  // La sugerencia se aplica una sola vez: si el conductor la borra o la cambia,
  // el efecto no vuelve a pisar su decisión.
  let distanciaSugeridaAplicada = false;
  let motivo = $state('');
  let erroresValidacionCancelacion = $state<Record<string, string>>({});
  let cancelando = $state(false);
  let mensajeExito = $state('');
  let mensajeCancelacion = $state('');

  let claveArribo = $state<string | null>(null);
  let claveInicio = $state<string | null>(null);
  let claveFinalizacion = $state<string | null>(null);
  let claveCancelacion = $state<string | null>(null);

  const erroresServidorInicio = $derived(inicio.isError ? erroresCampoDe(inicio.error) : {});
  const erroresInicio = $derived({ ...erroresServidorInicio, ...erroresValidacionInicio });
  const errorInicio = $derived(inicio.isError ? mensajeDeAccionViaje(inicio.error) : '');

  const erroresServidorFinalizacion = $derived(
    finalizacion.isError ? erroresCampoDe(finalizacion.error) : {}
  );
  const erroresFinalizacion = $derived({
    ...erroresServidorFinalizacion,
    ...erroresValidacionFinalizacion
  });
  const errorFinalizacion = $derived(
    finalizacion.isError ? mensajeDeAccionViaje(finalizacion.error) : ''
  );

  const erroresServidorCancelacion = $derived(
    cancelacion.isError ? erroresCampoDe(cancelacion.error) : {}
  );
  const erroresCancelacion = $derived({
    ...erroresServidorCancelacion,
    ...erroresValidacionCancelacion
  });
  const errorCancelacion = $derived(
    cancelacion.isError ? mensajeDeAccionViaje(cancelacion.error) : ''
  );

  const errorArribo = $derived(arribo.isError ? mensajeDeAccionViaje(arribo.error) : '');
  const codigoBloqueado = $derived(
    Boolean(viaje && (viaje.inicioBloqueado || !viaje.codigoEmitido))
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

  // La distancia del recorrido real arranca con la estimación persistida por el
  // backend al crear el viaje (origen → destino). Sólo se propone si el campo
  // sigue vacío y el viaje ya está en curso; después queda a cargo del conductor.
  $effect(() => {
    if (distanciaSugeridaAplicada) {
      return;
    }
    if (distancia.trim() !== '') {
      // El conductor escribió antes de que llegara la sugerencia: la respetamos.
      distanciaSugeridaAplicada = true;
      return;
    }
    if (!viaje || viaje.estado !== 'en_curso') {
      return;
    }
    const sugerida = viaje.estimacion?.distanciaMetros;
    if (typeof sugerida !== 'number' || !Number.isFinite(sugerida) || sugerida <= 0) {
      return;
    }
    distancia = String(sugerida);
    distanciaSugeridaAplicada = true;
  });

  onDestroy(() => {
    controladorSse?.abort();
  });

  function invalidarTrasCierre(): void {
    void consultas.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
    void consultas.invalidateQueries({ queryKey: CLAVE_OFERTAS_CONDUCTOR });
    void consultas.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    void consultas.invalidateQueries({ queryKey: CLAVE_HISTORIAL_VIAJES });
  }

  function alEventoSse(evento: EventoSse<unknown>): void {
    if (evento.evento === 'snapshot') {
      if (!esViaje(evento.datos)) {
        return;
      }
      consultas.setQueryData(CLAVE_VIAJE(viajeId), evento.datos);
      if (evento.datos.estado === 'en_curso' || esEstadoTerminal(evento.datos.estado)) {
        codigo = '';
      }
      if (esEstadoTerminal(evento.datos.estado)) {
        invalidarTrasCierre();
      }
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
      codigo = '';
    }

    if (esEstadoTerminal(actualizado.estado)) {
      invalidarTrasCierre();
    }
  }

  function marcarArribo(): void {
    mensajeExito = '';
    mensajeCancelacion = '';
    arribo.reset();

    const clave = claveArribo ?? crearClaveIdempotencia();
    claveArribo = clave;

    arribo.mutate(
      { viajeId, claveIdempotencia: clave },
      {
        onSuccess: () => {
          claveArribo = null;
          mensajeExito =
            'Arribo registrado. Ahora podés iniciar el viaje con el código de 6 dígitos del pasajero.';
        }
      }
    );
  }

  function iniciar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacionInicio = {};
    mensajeExito = '';
    inicio.reset();

    const validacion = esquemaInicioViaje.safeParse({ codigoVerificacion: codigo });
    if (!validacion.success) {
      erroresValidacionInicio = erroresDeZod(validacion.error);
      return;
    }

    const clave = claveInicio ?? crearClaveIdempotencia();
    claveInicio = clave;

    inicio.mutate(
      { viajeId, datos: validacion.data, claveIdempotencia: clave },
      {
        onSuccess: () => {
          claveInicio = null;
          codigo = '';
          mensajeExito = 'Viaje iniciado. Buen viaje.';
        },
        onError: () => {
          // Un intento fallido puede haber dejado `inicioBloqueado` en el servidor.
          void consulta.refetch();
        }
      }
    );
  }

  function finalizar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacionFinalizacion = {};
    mensajeExito = '';
    finalizacion.reset();

    const validacion = esquemaFinalizacionViaje.safeParse({
      distanciaMetros: distancia,
      duracionSegundos: duracion,
      observaciones
    });
    if (!validacion.success) {
      erroresValidacionFinalizacion = erroresDeZod(validacion.error);
      return;
    }

    const datos: DatosFinalizacionViaje = {
      distanciaMetros: validacion.data.distanciaMetros,
      observaciones: validacion.data.observaciones
    };
    if (validacion.data.duracionSegundos !== undefined) {
      datos.duracionSegundos = validacion.data.duracionSegundos;
    }

    const clave = claveFinalizacion ?? crearClaveIdempotencia();
    claveFinalizacion = clave;

    finalizacion.mutate(
      { viajeId, datos, claveIdempotencia: clave },
      {
        onSuccess: () => {
          claveFinalizacion = null;
          mensajeExito = 'Viaje finalizado correctamente.';
          invalidarTrasCierre();
        }
      }
    );
  }

  function abrirCancelacion(): void {
    cancelando = true;
    motivo = '';
    erroresValidacionCancelacion = {};
    mensajeCancelacion = '';
    cancelacion.reset();
  }

  function enviarCancelacion(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacionCancelacion = {};
    cancelacion.reset();

    const validacion = esquemaCancelacionViaje.safeParse({ motivo });
    if (!validacion.success) {
      erroresValidacionCancelacion = erroresDeZod(validacion.error);
      return;
    }

    const clave = claveCancelacion ?? crearClaveIdempotencia();
    claveCancelacion = clave;

    cancelacion.mutate(
      { viajeId, datos: validacion.data, claveIdempotencia: clave },
      {
        onSuccess: (respuesta) => {
          claveCancelacion = null;
          cancelando = false;
          motivo = '';
          mensajeCancelacion = respuesta.solicitudReabierta
            ? 'Cancelaste el viaje. La solicitud volvió a búsqueda de conductor.'
            : 'Cancelaste el viaje.';
          invalidarTrasCierre();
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
    if (segundos < 60) {
      return `${Math.round(segundos)} s`;
    }
    const minutos = Math.floor(segundos / 60);
    const resto = Math.round(segundos % 60);
    return resto === 0 ? `${minutos} min` : `${minutos} min ${resto} s`;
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

  function textoCanceladoPor(valor: Viaje['canceladoPor']): string {
    switch (valor) {
      case 'cliente':
        return 'El pasajero canceló el viaje.';
      case 'conductor':
        return 'Cancelaste el viaje.';
      case 'operador':
        return 'Operaciones canceló el viaje.';
      default:
        return 'El viaje fue cancelado.';
    }
  }
</script>

<svelte:head>
  <title>Viaje del chofer · TaxII</title>
</svelte:head>

{#if !viajeId}
  <ErrorState
    titulo="Viaje no encontrado"
    mensaje="La dirección no incluye un identificador de viaje."
  />
{:else if consulta.isPending}
  <LoadingState
    mensaje="Cargando viaje…"
    descripcion="Estamos recuperando el estado del viaje y tus acciones disponibles."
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
            class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO_VIAJE[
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
              {#if viaje.estimacion}
                {formatearDistancia(viaje.estimacion.distanciaMetros)} ·
                {formatearDuracion(viaje.estimacion.duracionSegundos)}
              {:else}
                Sin estimación
              {/if}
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
        {#if viaje.recorrido?.observaciones}
          <p class="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <span class="font-medium">Observaciones: </span>{viaje.recorrido.observaciones}
          </p>
        {/if}
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Acciones del conductor</CardTitle>
        <CardDescription>
          Las acciones disponibles dependen del estado actual del viaje.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        {#if mensajeExito}
          <p
            role="status"
            class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            {mensajeExito}
          </p>
        {/if}

        {#if viaje.estado === 'asignado'}
          <section class="space-y-3" aria-labelledby="accion-arribo">
            <h3 id="accion-arribo" class="text-sm font-semibold">Llegada al punto de retiro</h3>
            <p class="text-sm text-muted-foreground">
              Cuando estés en el punto de origen, avisá para habilitar el inicio con el código del
              pasajero.
            </p>
            <Button onclick={marcarArribo} disabled={arribo.isPending} aria-busy={arribo.isPending}>
              {#if arribo.isPending}
                Registrando arribo…
              {:else}
                Llegué al punto de retiro
              {/if}
            </Button>
            {#if errorArribo}
              <p
                role="alert"
                class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorArribo}
                {#if detalleDeError(arribo.error)}
                  <span class="mt-1 block text-xs text-destructive/80">
                    {detalleDeError(arribo.error)}
                  </span>
                {/if}
              </p>
            {/if}
          </section>
        {:else if viaje.estado === 'arribado'}
          <section class="space-y-3" aria-labelledby="accion-inicio">
            <h3 id="accion-inicio" class="text-sm font-semibold">Iniciar el viaje</h3>

            {#if viaje.inicioBloqueado}
              <p
                role="alert"
                class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                Se agotaron los intentos de verificación. El pasajero debe emitir un código nuevo
                para desbloquear el inicio.
              </p>
            {:else if !viaje.codigoEmitido}
              <p class="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                El pasajero todavía no emitió el código de 6 dígitos. Cuando lo haga, ingresalo acá.
              </p>
            {/if}

            <form class="space-y-3" onsubmit={iniciar} novalidate aria-label="Iniciar viaje">
              <div class="max-w-xs space-y-2">
                <Label for="codigo-verificacion">Código de verificación</Label>
                <Input
                  id="codigo-verificacion"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength={6}
                  placeholder="123456"
                  bind:value={codigo}
                  disabled={inicio.isPending || codigoBloqueado}
                  aria-invalid={Boolean(erroresInicio.codigoVerificacion)}
                  aria-describedby={erroresInicio.codigoVerificacion
                    ? 'error-codigo-verificacion'
                    : undefined}
                />
                {#if erroresInicio.codigoVerificacion}
                  <p id="error-codigo-verificacion" class="text-sm text-destructive">
                    {erroresInicio.codigoVerificacion}
                  </p>
                {:else}
                  <p class="text-xs text-muted-foreground">
                    Es el código de un solo uso que te comparte el pasajero.
                  </p>
                {/if}
              </div>

              {#if errorInicio}
                <p
                  role="alert"
                  class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {errorInicio}
                  {#if detalleDeError(inicio.error)}
                    <span class="mt-1 block text-xs text-destructive/80">
                      {detalleDeError(inicio.error)}
                    </span>
                  {/if}
                </p>
              {/if}

              <Button
                type="submit"
                disabled={inicio.isPending || codigoBloqueado}
                aria-busy={inicio.isPending}
              >
                {#if inicio.isPending}
                  Iniciando…
                {:else}
                  Iniciar viaje
                {/if}
              </Button>
            </form>
          </section>
        {:else if viaje.estado === 'en_curso'}
          <section class="space-y-3" aria-labelledby="accion-finalizacion">
            <h3 id="accion-finalizacion" class="text-sm font-semibold">Finalizar el viaje</h3>
            <p class="text-sm text-muted-foreground">
              Sugerimos la distancia calculada desde el origen y el destino del viaje. Podés
              ajustarla si el recorrido real fue distinto. La duración es opcional: si la omitís, se
              calcula desde el inicio del viaje.
            </p>

            <form class="space-y-4" onsubmit={finalizar} novalidate aria-label="Finalizar viaje">
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="space-y-2">
                  <Label for="distancia-metros">Distancia recorrida (metros)</Label>
                  <Input
                    id="distancia-metros"
                    inputmode="decimal"
                    placeholder="2450"
                    bind:value={distancia}
                    disabled={finalizacion.isPending}
                    aria-invalid={Boolean(erroresFinalizacion.distanciaMetros)}
                    aria-describedby={erroresFinalizacion.distanciaMetros
                      ? 'error-distancia-metros'
                      : undefined}
                  />
                  {#if erroresFinalizacion.distanciaMetros}
                    <p id="error-distancia-metros" class="text-sm text-destructive">
                      {erroresFinalizacion.distanciaMetros}
                    </p>
                  {:else}
                    <p class="text-xs text-muted-foreground">
                      Calculada desde el origen y el destino del viaje. Ajustala si el recorrido
                      real fue distinto. Obligatoria, entre 0 y 1000000 metros.
                    </p>
                  {/if}
                </div>

                <div class="space-y-2">
                  <Label for="duracion-segundos">Duración (segundos, opcional)</Label>
                  <Input
                    id="duracion-segundos"
                    inputmode="numeric"
                    placeholder="1200"
                    bind:value={duracion}
                    disabled={finalizacion.isPending}
                    aria-invalid={Boolean(erroresFinalizacion.duracionSegundos)}
                    aria-describedby={erroresFinalizacion.duracionSegundos
                      ? 'error-duracion-segundos'
                      : undefined}
                  />
                  {#if erroresFinalizacion.duracionSegundos}
                    <p id="error-duracion-segundos" class="text-sm text-destructive">
                      {erroresFinalizacion.duracionSegundos}
                    </p>
                  {/if}
                </div>
              </div>

              <div class="space-y-2">
                <Label for="observaciones-finalizacion">Observaciones (opcional)</Label>
                <Textarea
                  id="observaciones-finalizacion"
                  maxlength={500}
                  placeholder="Novedades del viaje, incidentes o comentarios…"
                  bind:value={observaciones}
                  disabled={finalizacion.isPending}
                  aria-invalid={Boolean(erroresFinalizacion.observaciones)}
                  aria-describedby={erroresFinalizacion.observaciones
                    ? 'error-observaciones-finalizacion'
                    : undefined}
                />
                {#if erroresFinalizacion.observaciones}
                  <p id="error-observaciones-finalizacion" class="text-sm text-destructive">
                    {erroresFinalizacion.observaciones}
                  </p>
                {:else}
                  <p class="text-xs text-muted-foreground">Hasta 500 caracteres.</p>
                {/if}
              </div>

              {#if errorFinalizacion}
                <p
                  role="alert"
                  class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {errorFinalizacion}
                  {#if detalleDeError(finalizacion.error)}
                    <span class="mt-1 block text-xs text-destructive/80">
                      {detalleDeError(finalizacion.error)}
                    </span>
                  {/if}
                </p>
              {/if}

              <Button
                type="submit"
                disabled={finalizacion.isPending}
                aria-busy={finalizacion.isPending}
              >
                {#if finalizacion.isPending}
                  Finalizando…
                {:else}
                  Finalizar viaje
                {/if}
              </Button>
            </form>
          </section>
        {:else if viaje.estado === 'finalizado'}
          <div class="space-y-3 text-sm">
            <p class="font-medium">El viaje finalizó correctamente.</p>
            {#if viaje.recorrido}
              <p class="text-muted-foreground">
                Recorrido informado: {formatearDistancia(viaje.recorrido.distanciaMetros)} ·
                {formatearDuracion(viaje.recorrido.duracionSegundos)}.
              </p>
            {/if}
            <div class="flex flex-wrap items-center gap-2">
              <a
                href="/chofer/ofertas"
                class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Route class="size-4" aria-hidden="true" />
                Volver a ofertas
              </a>
              <a
                href="/chofer"
                class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Ir al panel
              </a>
            </div>
          </div>
        {:else if viaje.estado === 'cancelado'}
          <div class="space-y-3 text-sm">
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
            {:else}
              <p class="text-muted-foreground">
                Si la cancelación ocurrió antes de iniciar, la solicitud vuelve a búsqueda de
                conductor.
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
            <a
              href="/chofer/ofertas"
              class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Route class="size-4" aria-hidden="true" />
              Volver a ofertas
            </a>
          </div>
        {/if}

        {#if (viaje.estado === 'asignado' || viaje.estado === 'arribado') && !mensajeCancelacion}
          <section class="space-y-3 border-t pt-4" aria-labelledby="cancelar-viaje-conductor">
            <h3 id="cancelar-viaje-conductor" class="text-sm font-semibold">Cancelar viaje</h3>

            {#if !cancelando}
              <p class="text-sm text-muted-foreground">
                Podés cancelar mientras el viaje no haya comenzado. La solicitud vuelve al despacho
                para buscar otro conductor.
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
                  <Label for="motivo-cancelacion-conductor">Motivo de la cancelación</Label>
                  <Textarea
                    id="motivo-cancelacion-conductor"
                    placeholder="Contanos por qué cancelás el viaje…"
                    maxlength={300}
                    bind:value={motivo}
                    disabled={cancelacion.isPending}
                    aria-invalid={Boolean(erroresCancelacion.motivo)}
                    aria-describedby={erroresCancelacion.motivo
                      ? 'error-motivo-cancelacion-conductor'
                      : undefined}
                  />
                  {#if erroresCancelacion.motivo}
                    <p id="error-motivo-cancelacion-conductor" class="text-sm text-destructive">
                      {erroresCancelacion.motivo}
                    </p>
                  {:else}
                    <p class="text-xs text-muted-foreground">Entre 5 y 300 caracteres.</p>
                  {/if}
                </div>

                {#if errorCancelacion}
                  <p
                    role="alert"
                    class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                  >
                    {errorCancelacion}
                    {#if detalleDeError(cancelacion.error)}
                      <span class="mt-1 block text-xs text-destructive/80">
                        {detalleDeError(cancelacion.error)}
                      </span>
                    {/if}
                  </p>
                {/if}

                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={cancelacion.isPending}
                    aria-busy={cancelacion.isPending}
                  >
                    {cancelacion.isPending ? 'Cancelando…' : 'Confirmar cancelación'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onclick={() => {
                      cancelando = false;
                      erroresValidacionCancelacion = {};
                    }}
                    disabled={cancelacion.isPending}
                  >
                    Volver
                  </Button>
                </div>
              </form>
            {/if}
          </section>
        {:else if viaje.estado === 'en_curso'}
          <p class="border-t pt-4 text-sm text-muted-foreground">
            No podés cancelar un viaje en curso desde la aplicación. Si hay una emergencia,
            comunicate con operaciones.
          </p>
        {/if}
      </CardContent>
    </Card>

    <div class="rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
      <MapPin class="mr-1 inline size-3.5" aria-hidden="true" />
      El punto de retiro es el origen del viaje.
    </div>

    <LineaTiempoViaje eventos={timeline} />
  </div>
{/if}
