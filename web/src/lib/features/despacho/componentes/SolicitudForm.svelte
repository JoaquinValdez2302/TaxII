<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, MapPin, Route } from '@lucide/svelte';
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
  import {
    opcionesDireccionesFrecuentes,
    opcionesPreferenciasCliente
  } from '$lib/features/clientes/queries.js';
  import { detalleDeError, erroresCampoDe, mensajeDeError } from '../errores.js';
  import { erroresDeZod, esquemaRecorrido, esquemaSolicitud } from '../esquemas.js';
  import { usarMutacionCrearSolicitud, usarMutacionEstimarRecorrido } from '../mutaciones.js';
  import type { RespuestaEstimacion, RespuestaSolicitud } from '../tipos.js';
  import ChoferesCerca from '$lib/features/ubicacion/componentes/ChoferesCerca.svelte';
  import type { FiltrosConteoCercanos } from '$lib/features/ubicacion/tipos.js';
  import CampoPunto from './CampoPunto.svelte';
  import MapaPuntos from '$lib/mapa/MapaPuntos.svelte';

  type Props = {
    onCreada: (respuesta: RespuestaSolicitud) => void;
  };

  let { onCreada }: Props = $props();

  const direcciones = createQuery(() => opcionesDireccionesFrecuentes());
  const preferencias = createQuery(() => opcionesPreferenciasCliente());
  const estimar = usarMutacionEstimarRecorrido();
  const crear = usarMutacionCrearSolicitud();

  let origenLatitud = $state('');
  let origenLongitud = $state('');
  let origenDireccion = $state('');
  let destinoLatitud = $state('');
  let destinoLongitud = $state('');
  let destinoDireccion = $state('');
  let tipoVehiculo = $state<'auto' | 'moto' | ''>('');
  let plazas = $state('1');
  let accesible = $state(false);
  let erroresValidacion = $state<Record<string, string>>({});
  let resultadoEstimacion = $state<{ firma: string; datos: RespuestaEstimacion } | null>(null);
  let preferenciasAplicadas = $state(false);
  let claveSolicitud = $state<string | null>(null);

  const direccionesUsables = $derived(
    (direcciones.data ?? []).filter(
      (direccion) => direccion.latitud !== null && direccion.longitud !== null
    )
  );

  const firma = $derived(
    [origenLatitud, origenLongitud, destinoLatitud, destinoLongitud].join('|')
  );

  /**
   * Filtros del conteo de choferes cerca del origen. Es `null` hasta que hay un origen
   * válido, y así la consulta no sale. Incluye tipo de vehículo, plazas y accesibilidad
   * porque el número tiene que responder a lo que el pasajero va a pedir: con «moto» elegida,
   * los autos cercanos no le sirven.
   */
  const filtrosCercanos = $derived.by((): FiltrosConteoCercanos | null => {
    const latitud = Number(origenLatitud);
    const longitud = Number(origenLongitud);
    if (!origenLatitud || !origenLongitud || Number.isNaN(latitud) || Number.isNaN(longitud)) {
      return null;
    }
    // Un punto fuera de rango no se pregunta: el servidor lo rechazaría con 400. Pasa de verdad
    // mientras alguien escribe una coordenada en el camino degradado, donde «9», «99» y «999»
    // son estados intermedios de teclear «-99».
    if (latitud < -90 || latitud > 90 || longitud < -180 || longitud > 180) {
      return null;
    }
    const plazasPedidas = Number(plazas);
    return {
      latitud,
      longitud,
      tipoVehiculo: tipoVehiculo === '' ? null : tipoVehiculo,
      plazas: Number.isFinite(plazasPedidas) && plazasPedidas > 0 ? plazasPedidas : 1,
      accesible
    };
  });
  const estimacionVigente = $derived(
    resultadoEstimacion && resultadoEstimacion.firma === firma ? resultadoEstimacion.datos : null
  );

  $effect(() => {
    if (!preferenciasAplicadas && preferencias.data) {
      const tipo = preferencias.data.tipoVehiculo;
      tipoVehiculo = tipo === 'auto' || tipo === 'moto' ? tipo : '';
      accesible = preferencias.data.requiereAccesibilidad;
      preferenciasAplicadas = true;
    }
  });

  const erroresServidor = $derived(
    crear.isError
      ? erroresCampoDe(crear.error)
      : estimar.isError
        ? erroresCampoDe(estimar.error)
        : {}
  );
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });

  function puntos() {
    return {
      origen: {
        latitud: origenLatitud,
        longitud: origenLongitud,
        direccion: origenDireccion
      },
      destino: {
        latitud: destinoLatitud,
        longitud: destinoLongitud,
        direccion: destinoDireccion
      }
    };
  }

  function estimarRecorrido(): void {
    erroresValidacion = {};
    estimar.reset();
    crear.reset();
    resultadoEstimacion = null;

    const validacion = esquemaRecorrido.safeParse(puntos());
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    const firmaSolicitada = firma;
    estimar.mutate(validacion.data, {
      onSuccess: (datos) => {
        if (firma === firmaSolicitada) {
          resultadoEstimacion = { firma: firmaSolicitada, datos };
        }
      }
    });
  }

  function pedirViaje(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    crear.reset();
    estimar.reset();

    const validacion = esquemaSolicitud.safeParse({
      ...puntos(),
      tipoVehiculo: tipoVehiculo === '' ? null : tipoVehiculo,
      plazas: Number(plazas),
      accesible
    });

    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    // La misma clave sobrevive a un fallo de red: si el servidor ya creó la
    // solicitud, el reintento devuelve ese resultado en vez de crear otra.
    const clave = claveSolicitud ?? crearClaveIdempotencia();
    claveSolicitud = clave;

    crear.mutate(
      {
        datos: validacion.data,
        claveIdempotencia: clave
      },
      { onSuccess: onCreada }
    );
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    return segundos < 60 ? `${Math.round(segundos)} s` : `${Math.round(segundos / 60)} min`;
  }

  const errorGeneralCrear = $derived(crear.isError ? mensajeDeError(crear.error) : '');
  const detalleCrear = $derived(crear.isError ? detalleDeError(crear.error) : undefined);
</script>

<form class="space-y-6" onsubmit={pedirViaje} novalidate aria-label="Solicitar viaje">
  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Origen y destino</CardTitle>
      <CardDescription>
        Elegí en el mapa qué punto querés fijar y tocalo. También podés usar una dirección
        guardada o tu ubicación actual.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      {#if direcciones.isError}
        <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No pudimos cargar tus direcciones guardadas. Podés elegir los puntos en el mapa.
        </p>
      {/if}

      <MapaPuntos
        bind:origenLatitud
        bind:origenLongitud
        bind:origenDireccion
        bind:destinoLatitud
        bind:destinoLongitud
        bind:destinoDireccion
      />

      <CampoPunto
        titulo="Origen"
        id="origen"
        bind:latitud={origenLatitud}
        bind:longitud={origenLongitud}
        bind:direccion={origenDireccion}
        direcciones={direccionesUsables}
        {erroresCampo}
      />

      <ChoferesCerca filtros={filtrosCercanos} />

      <CampoPunto
        titulo="Destino"
        id="destino"
        bind:latitud={destinoLatitud}
        bind:longitud={destinoLongitud}
        bind:direccion={destinoDireccion}
        direcciones={direccionesUsables}
        {erroresCampo}
      />
    </CardContent>
  </Card>

  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Estimación del recorrido</CardTitle>
      <CardDescription>
        Consultá distancia y duración antes de pedir. La estimación no incluye un precio.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      <Button
        type="button"
        variant="outline"
        onclick={estimarRecorrido}
        disabled={estimar.isPending || crear.isPending}
        aria-busy={estimar.isPending}
      >
        {#if estimar.isPending}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          Calculando…
        {:else}
          <Route class="size-4" aria-hidden="true" />
          Calcular estimación
        {/if}
      </Button>

      {#if estimacionVigente}
        <div
          role="status"
          class="grid gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 sm:grid-cols-2"
        >
          <p>
            <span class="block text-xs uppercase tracking-wide text-sky-700">Distancia</span>
            <span class="text-lg font-semibold">
              {formatearDistancia(estimacionVigente.estimacion.distanciaMetros)}
            </span>
          </p>
          <p>
            <span class="block text-xs uppercase tracking-wide text-sky-700">Duración</span>
            <span class="text-lg font-semibold">
              {formatearDuracion(estimacionVigente.estimacion.duracionSegundos)}
            </span>
          </p>
        </div>
      {/if}

      {#if estimar.isError}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {mensajeDeError(estimar.error)}
          {#if detalleDeError(estimar.error)}
            <span class="mt-1 block text-xs text-destructive/80">
              {detalleDeError(estimar.error)}
            </span>
          {/if}
        </p>
      {/if}
    </CardContent>
  </Card>

  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Preferencias del viaje</CardTitle>
      <CardDescription>
        Se completan con tus preferencias guardadas y podés ajustarlas para este pedido.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-5">
      <div class="grid gap-5 sm:grid-cols-2">
        <div class="space-y-2">
          <Label for="solicitud-tipoVehiculo">Tipo de vehículo</Label>
          <Select id="solicitud-tipoVehiculo" bind:value={tipoVehiculo}>
            <option value="">Cualquiera</option>
            <option value="auto">Auto</option>
            <option value="moto">Moto</option>
          </Select>
        </div>

        <div class="space-y-2">
          <Label for="solicitud-plazas">Plazas</Label>
          <Select id="solicitud-plazas" bind:value={plazas}>
            {#each ['1', '2', '3', '4', '5', '6'] as cantidad (cantidad)}
              <option value={cantidad}>{cantidad}</option>
            {/each}
          </Select>
          {#if erroresCampo.plazas}
            <p class="text-sm text-destructive">{erroresCampo.plazas}</p>
          {/if}
        </div>
      </div>

      <label class="flex items-start gap-3 rounded-lg border p-4 text-sm">
        <input
          type="checkbox"
          class="mt-0.5 size-4 rounded border-input accent-primary"
          bind:checked={accesible}
        />
        <span>
          <span class="font-medium">Necesito accesibilidad</span>
          <span class="block text-muted-foreground">
            Se enviará como requisito para la búsqueda de conductor.
          </span>
        </span>
      </label>

      {#if crear.isError && errorGeneralCrear}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorGeneralCrear}
          {#if detalleCrear}
            <span class="mt-1 block text-xs text-destructive/80">{detalleCrear}</span>
          {/if}
        </p>
      {/if}

      <Button
        type="submit"
        disabled={crear.isPending || estimar.isPending}
        aria-busy={crear.isPending}
      >
        {#if crear.isPending}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          Creando solicitud…
        {:else}
          <MapPin class="size-4" aria-hidden="true" />
          Pedir viaje
        {/if}
      </Button>
    </CardContent>
  </Card>
</form>
