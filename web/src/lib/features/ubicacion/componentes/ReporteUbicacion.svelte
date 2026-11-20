<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import {
    CircleCheck,
    Crosshair,
    LoaderCircle,
    MapPin,
    Navigation,
    TriangleAlert
  } from '@lucide/svelte';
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
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    esConductorNoEncontrado,
    mensajeDeError
  } from '$lib/features/conductores/errores.js';
  import { opcionesPerfilConductor } from '$lib/features/conductores/queries.js';
  import { detalleDeUbicacion, mensajeDeGeolocalizacion, mensajeDeUbicacion } from '../errores.js';
  import { erroresDeZod, esquemaCoordenadasManuales } from '../esquemas.js';
  import { usarMutacionRegistrarPosicion } from '../mutaciones.js';
  import { opcionesPosicionActual } from '../queries.js';
  import { crearReportePeriodico } from '../reportador.js';
  import type { DatosPosicion } from '../tipos.js';

  type Props = {
    intervaloMs?: number;
  };

  let { intervaloMs = 5000 }: Props = $props();

  /** Obelisco, CABA: posición de demostración cuando no hay GPS disponible. */
  const POSICION_SIMULADA = { latitud: -34.6037, longitud: -58.3816 };

  const perfil = createQuery(() => opcionesPerfilConductor());
  const posicion = createQuery(() => opcionesPosicionActual());
  const mutacion = usarMutacionRegistrarPosicion();

  let latitud = $state('');
  let longitud = $state('');
  let exactitudMetros = $state<number | null>(null);
  let errorLocal = $state('');
  let mensajeOk = $state('');
  let ultimoErrorEnvio = $state('');
  let ultimaActualizacion = $state<string | null>(null);
  let posicionSincronizada = $state<string | null>(null);
  let errorValidacion = $state<Record<string, string>>({});
  let enviandoManual = $state(false);
  let origenEnvio: 'manual' | 'gps' | 'simulada' | 'periodico' = 'manual';

  function leerCoordenadas(la: string, lo: string): { latitud: number; longitud: number } | null {
    if (la.trim() === '' || lo.trim() === '') {
      return null;
    }
    const lat = Number(la.replace(',', '.'));
    const lon = Number(lo.replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null;
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return null;
    }
    return { latitud: lat, longitud: lon };
  }

  function formatearFechaHora(valor: string): string {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) {
      return valor;
    }
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'medium'
    }).format(fecha);
  }

  function formatearHora(fecha: Date): string {
    return new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(fecha);
  }

  function datosActuales(): DatosPosicion | null {
    const coordenadas = leerCoordenadas(latitud, longitud);
    if (!coordenadas) {
      return null;
    }
    const datos: DatosPosicion = coordenadas;
    if (exactitudMetros !== null) {
      datos.exactitudMetros = exactitudMetros;
    }
    return datos;
  }

  const perfilData = $derived(perfil.data?.perfil ?? null);
  const perfilNoExiste = $derived(perfil.isError && esConductorNoEncontrado(perfil.error));
  const conectado = $derived(perfilData !== null && perfilData.estadoOperativo !== 'desconectado');
  const coordenadasValidas = $derived(leerCoordenadas(latitud, longitud));
  const datosListos = $derived(conectado && coordenadasValidas !== null);

  $effect(() => {
    const actual = posicion.data;
    if (!actual || actual.recibidaEn === posicionSincronizada) {
      return;
    }
    latitud = String(actual.latitud);
    longitud = String(actual.longitud);
    exactitudMetros = actual.exactitudMetros ?? null;
    ultimaActualizacion = actual.recibidaEn;
    posicionSincronizada = actual.recibidaEn;
  });

  $effect(() => {
    if (!mutacion.isSuccess || !mutacion.data) {
      return;
    }
    ultimaActualizacion = mutacion.data.recibidaEn;
    if (origenEnvio !== 'periodico') {
      mensajeOk = `Ubicación aceptada por el servidor a las ${formatearHora(new Date())}.`;
    }
    ultimoErrorEnvio = '';
    errorLocal = '';
  });

  $effect(() => {
    if (!mutacion.isError) {
      return;
    }
    ultimoErrorEnvio = mensajeDeUbicacion(mutacion.error);
    mensajeOk = '';
  });

  $effect(() => {
    if (!datosListos) {
      return;
    }
    const reporte = crearReportePeriodico({
      intervaloMs,
      enviar: () => {
        const datos = datosActuales();
        if (!datos) {
          return;
        }
        origenEnvio = 'periodico';
        mutacion.mutate(datos);
      }
    });
    reporte.iniciar();
    return () => reporte.detener();
  });

  function enviarDatos(datos: DatosPosicion, origen: 'manual' | 'gps' | 'simulada'): void {
    errorValidacion = {};
    errorLocal = '';
    ultimoErrorEnvio = '';
    origenEnvio = origen;
    mensajeOk =
      origen === 'gps'
        ? 'Enviando la ubicación del navegador…'
        : origen === 'simulada'
          ? 'Enviando la ubicación simulada…'
          : '';
    enviandoManual = true;
    mutacion.reset();
    mutacion.mutate(datos, {
      onSettled: () => {
        enviandoManual = false;
      }
    });
  }

  function enviarManual(evento: SubmitEvent): void {
    evento.preventDefault();
    if (!conectado) {
      errorLocal =
        'Estás desconectado. Conectate desde el panel del chofer para reportar tu ubicación.';
      return;
    }
    const validacion = esquemaCoordenadasManuales.safeParse({ latitud, longitud });
    if (!validacion.success) {
      errorValidacion = erroresDeZod(validacion.error);
      return;
    }
    enviarDatos(validacion.data, 'manual');
  }

  function usarMiUbicacion(): void {
    errorLocal = '';
    errorValidacion = {};
    if (!conectado) {
      errorLocal =
        'Estás desconectado. Conectate desde el panel del chofer para reportar tu ubicación.';
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      errorLocal =
        'Tu navegador no ofrece geolocalización. Usá las coordenadas manuales o la ubicación simulada.';
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (resultado) => {
        const la = resultado.coords.latitude;
        const lo = resultado.coords.longitude;
        const exactitud = Number.isFinite(resultado.coords.accuracy)
          ? Math.round(resultado.coords.accuracy)
          : null;
        latitud = la.toFixed(6);
        longitud = lo.toFixed(6);
        exactitudMetros = exactitud;
        enviarDatos(
          exactitud === null
            ? { latitud: la, longitud: lo }
            : { latitud: la, longitud: lo, exactitudMetros: exactitud },
          'gps'
        );
      },
      (error) => {
        errorLocal = mensajeDeGeolocalizacion(error);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 }
    );
  }

  function usarPosicionSimulada(): void {
    if (!conectado) {
      errorLocal =
        'Estás desconectado. Conectate desde el panel del chofer para reportar tu ubicación.';
      return;
    }
    latitud = String(POSICION_SIMULADA.latitud);
    longitud = String(POSICION_SIMULADA.longitud);
    exactitudMetros = 25;
    enviarDatos({ ...POSICION_SIMULADA, exactitudMetros: 25 }, 'simulada');
  }

  function alEditarCoordenadas(): void {
    exactitudMetros = null;
    errorValidacion = {};
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Ubicación del conductor</CardTitle>
    <CardDescription>
      Reportá tu posición mientras estés conectado. Se envía automáticamente cada 5 segundos
      mientras esta pantalla permanezca abierta.
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-5">
    {#if perfil.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando tu perfil de conductor…
      </p>
    {:else if perfilNoExiste}
      <EmptyState
        titulo="Primero creá tu perfil de conductor"
        descripcion="El reporte de ubicación requiere un perfil y estar conectado."
        icono={MapPin}
      >
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Ir a mi perfil
        </a>
      </EmptyState>
    {:else if perfil.isError}
      <ErrorState
        mensaje={mensajeDeError(perfil.error)}
        detalle={detalleDeError(perfil.error)}
        reintentando={perfil.isFetching}
        onReintentar={() => void perfil.refetch()}
      />
    {:else if perfilData}
      {#if !conectado}
        <div
          class="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <TriangleAlert class="size-4" aria-hidden="true" />
            No estás conectado
          </p>
          <p>
            El backend rechaza el reporte de ubicación si el conductor está desconectado. Conectate
            desde el panel del chofer para habilitar el envío automático.
          </p>
          <a
            href="/chofer"
            class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Ir al panel y conectarme
          </a>
        </div>
      {:else}
        <div
          class="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p class="flex items-center gap-2 font-medium">
            <Navigation class="size-4" aria-hidden="true" />
            Conectado
          </p>
          <p class="mt-1">
            {#if datosListos}
              Reporte automático activo: mientras esta pantalla esté abierta enviamos tu última
              posición cada 5 segundos. Al desconectarte o salir de la pantalla, el envío se
              detiene.
            {:else}
              Ingresá tus coordenadas o usá tu ubicación para iniciar el reporte automático cada 5
              segundos mientras esta pantalla esté abierta.
            {/if}
          </p>
        </div>

        <form class="space-y-4" onsubmit={enviarManual} novalidate aria-label="Reportar ubicación">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <Label for="ubicacion-latitud">Latitud</Label>
              <Input
                id="ubicacion-latitud"
                inputmode="decimal"
                placeholder="-34.6037"
                bind:value={latitud}
                oninput={alEditarCoordenadas}
                disabled={enviandoManual}
                aria-invalid={Boolean(errorValidacion.latitud)}
                aria-describedby={errorValidacion.latitud ? 'error-ubicacion-latitud' : undefined}
              />
              {#if errorValidacion.latitud}
                <p id="error-ubicacion-latitud" class="text-sm text-destructive">
                  {errorValidacion.latitud}
                </p>
              {/if}
            </div>

            <div class="space-y-2">
              <Label for="ubicacion-longitud">Longitud</Label>
              <Input
                id="ubicacion-longitud"
                inputmode="decimal"
                placeholder="-58.3816"
                bind:value={longitud}
                oninput={alEditarCoordenadas}
                disabled={enviandoManual}
                aria-invalid={Boolean(errorValidacion.longitud)}
                aria-describedby={errorValidacion.longitud ? 'error-ubicacion-longitud' : undefined}
              />
              {#if errorValidacion.longitud}
                <p id="error-ubicacion-longitud" class="text-sm text-destructive">
                  {errorValidacion.longitud}
                </p>
              {/if}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onclick={usarMiUbicacion}
              disabled={enviandoManual}
            >
              <Crosshair class="size-4" aria-hidden="true" />
              Usar mi ubicación
            </Button>
            <Button
              type="button"
              variant="outline"
              onclick={usarPosicionSimulada}
              disabled={enviandoManual}
            >
              <MapPin class="size-4" aria-hidden="true" />
              Usar ubicación simulada (CABA)
            </Button>
            <Button type="submit" disabled={enviandoManual} aria-busy={enviandoManual}>
              {#if enviandoManual}
                <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                Enviando…
              {:else}
                Enviar ubicación
              {/if}
            </Button>
          </div>
        </form>

        {#if mensajeOk}
          <p
            role="status"
            class="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            <CircleCheck class="size-4" aria-hidden="true" />
            {mensajeOk}
          </p>
        {/if}

        {#if errorLocal}
          <p
            role="alert"
            class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {errorLocal}
          </p>
        {/if}

        {#if ultimoErrorEnvio}
          <p
            role="alert"
            class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {ultimoErrorEnvio}
            {#if detalleDeUbicacion(mutacion.error)}
              <span class="mt-1 block text-xs text-destructive/80">
                {detalleDeUbicacion(mutacion.error)}
              </span>
            {/if}
          </p>
        {/if}

        <dl class="grid gap-2 rounded-lg border bg-muted/30 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-muted-foreground">Última actualización aceptada</dt>
            <dd class="font-medium">
              {#if ultimaActualizacion}
                <time datetime={ultimaActualizacion}>
                  {formatearFechaHora(ultimaActualizacion)}
                </time>
              {:else}
                Todavía no enviaste una ubicación
              {/if}
            </dd>
          </div>
          <div>
            <dt class="text-muted-foreground">Coordenadas informadas</dt>
            <dd class="font-medium">
              {#if coordenadasValidas}
                {coordenadasValidas.latitud}, {coordenadasValidas.longitud}
              {:else}
                Sin coordenadas válidas
              {/if}
            </dd>
          </div>
        </dl>

        {#if posicion.isError}
          <p role="alert" class="text-sm text-destructive">
            No pudimos leer tu última posición registrada.
            <button
              type="button"
              class="underline underline-offset-2"
              onclick={() => void posicion.refetch()}
            >
              Reintentar
            </button>
          </p>
        {:else if posicion.isSuccess && posicion.data === null}
          <p class="text-xs text-muted-foreground">
            Todavía no hay una posición registrada en el servidor para tu usuario.
          </p>
        {/if}
      {/if}
    {/if}
  </CardContent>
</Card>
