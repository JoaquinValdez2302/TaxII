<script lang="ts">
  import { MapPin, Navigation } from '@lucide/svelte';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import type { Posicion } from '$lib/features/ubicacion/tipos.js';
  import type { EstadoViaje } from '../tipos.js';

  type Punto = { latitud: number; longitud: number; direccion?: string | null };

  type Props = {
    posicion: Posicion | null;
    origen: Punto;
    estado: EstadoViaje;
  };

  let { posicion, origen, estado }: Props = $props();

  /**
   * La antigüedad se recalcula con un reloj propio y no con la marca del evento: lo que le
   * importa al pasajero no es cuándo se reportó, sino cuánto hace que no se reporta. Si el
   * conductor deja de mandar posiciones, el número crece a la vista en lugar de quedarse
   * congelado mostrando un dato viejo como si fuera fresco.
   */
  let ahora = $state(Date.now());
  $effect(() => {
    const reloj = setInterval(() => {
      ahora = Date.now();
    }, 1000);
    return () => clearInterval(reloj);
  });

  const segundosDesde = $derived.by(() => {
    if (!posicion) return null;
    const marca = Date.parse(posicion.registradaEn);
    if (Number.isNaN(marca)) return null;
    return Math.max(0, Math.round((ahora - marca) / 1000));
  });

  // Más de medio minuto sin reportar no es un error, pero tampoco es tiempo real: se dice.
  const desactualizada = $derived(segundosDesde !== null && segundosDesde > 30);

  const metrosAlOrigen = $derived.by(() => {
    if (!posicion) return null;
    const R = 6_371_000;
    const aRad = (grados: number) => (grados * Math.PI) / 180;
    const dLat = aRad(origen.latitud - posicion.latitud);
    const dLon = aRad(origen.longitud - posicion.longitud);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(aRad(posicion.latitud)) * Math.cos(aRad(origen.latitud)) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  });

  const RUMBOS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
  const rumboCardinal = $derived.by(() => {
    if (posicion?.rumbo === null || posicion?.rumbo === undefined) return null;
    return RUMBOS[Math.round(posicion.rumbo / 45) % 8];
  });

  function distancia(metros: number): string {
    return metros < 1000 ? `${metros} m` : `${(metros / 1000).toFixed(1)} km`;
  }

  function antiguedad(segundos: number): string {
    if (segundos < 5) return 'hace un instante';
    if (segundos < 60) return `hace ${segundos} s`;
    const minutos = Math.round(segundos / 60);
    return `hace ${minutos} min`;
  }
</script>

<Card>
  <CardHeader>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <CardTitle class="text-lg">Dónde está tu conductor</CardTitle>
      {#if posicion && !desactualizada}
        <span
          role="status"
          class="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
        >
          <span class="relative flex size-2" aria-hidden="true">
            <span
              class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75"
            ></span>
            <span class="relative inline-flex size-2 rounded-full bg-emerald-500"></span>
          </span>
          En vivo
        </span>
      {:else if posicion}
        <span
          role="status"
          class="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900"
        >
          <span class="size-2 rounded-full bg-amber-500" aria-hidden="true"></span>
          Sin novedades
        </span>
      {/if}
    </div>
    <CardDescription>
      {#if estado === 'en_curso'}
        Su posición se actualiza mientras el viaje avanza.
      {:else}
        Su posición se actualiza mientras se acerca al punto de encuentro.
      {/if}
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-4">
    {#if !posicion}
      <p class="text-sm text-muted-foreground">
        Tu conductor todavía no reportó su ubicación. Va a aparecer acá en cuanto lo haga.
      </p>
    {:else}
      {#if metrosAlOrigen !== null && estado !== 'en_curso'}
        <div class="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
          <MapPin class="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p class="text-2xl font-semibold tabular-nums">{distancia(metrosAlOrigen)}</p>
            <p class="text-sm text-muted-foreground">
              en línea recta hasta
              {origen.direccion ?? 'el punto de encuentro'}
            </p>
          </div>
        </div>
      {/if}

      <dl class="grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt class="text-muted-foreground">Última señal</dt>
          <dd class="font-medium tabular-nums">
            {segundosDesde === null ? '—' : antiguedad(segundosDesde)}
          </dd>
        </div>
        {#if rumboCardinal}
          <div>
            <dt class="text-muted-foreground">Dirección</dt>
            <dd class="flex items-center gap-1.5 font-medium">
              <Navigation
                class="size-4 text-muted-foreground"
                style={`transform: rotate(${posicion.rumbo}deg)`}
                aria-hidden="true"
              />
              hacia el {rumboCardinal}
            </dd>
          </div>
        {/if}
        <div>
          <dt class="text-muted-foreground">Coordenadas</dt>
          <dd class="font-medium tabular-nums">
            {posicion.latitud.toFixed(5)}, {posicion.longitud.toFixed(5)}
          </dd>
        </div>
        {#if posicion.exactitudMetros !== null && posicion.exactitudMetros !== undefined}
          <div>
            <dt class="text-muted-foreground">Precisión</dt>
            <dd class="font-medium tabular-nums">± {Math.round(posicion.exactitudMetros)} m</dd>
          </div>
        {/if}
      </dl>

      {#if desactualizada}
        <p class="text-sm text-amber-900">
          Hace un rato que no recibimos una señal nueva. Puede estar en una zona sin cobertura.
        </p>
      {/if}
    {/if}
  </CardContent>
</Card>
