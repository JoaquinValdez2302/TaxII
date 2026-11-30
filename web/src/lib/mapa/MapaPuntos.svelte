<script lang="ts">
  import { onMount } from 'svelte';
  import 'leaflet/dist/leaflet.css';
  import type * as Leaflet from 'leaflet';
  import { LoaderCircle, LocateFixed, MapPin, Trash2 } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { normalizarCoordenada, puntoDesdeCoordenadas, textoCoordenadas } from './coordenadas.js';

  type PuntoEditable = 'origen' | 'destino';

  type Props = {
    origenLatitud?: string;
    origenLongitud?: string;
    origenDireccion?: string;
    destinoLatitud?: string;
    destinoLongitud?: string;
    destinoDireccion?: string;
    /**
     * `origen` deja un solo punto editable y esconde todo lo del destino. Lo usan las
     * pantallas que eligen una única posición: la ubicación del chofer y una dirección
     * guardada.
     */
    modo?: 'origen-destino' | 'origen';
    etiquetaOrigen?: string;
    etiquetaDestino?: string;
    /**
     * `false` esconde el botón de geolocalización del mapa. Lo usa la pantalla que ya tiene su
     * propio botón de «usar mi ubicación»: dos botones con el mismo nombre y distinto efecto
     * —uno mueve el marcador, el otro además reporta la posición al servidor— no es una
     * duplicación cosmética, es una pantalla que miente sobre lo que va a hacer.
     */
    mostrarMiUbicacion?: boolean;
  };

  let {
    origenLatitud = $bindable(''),
    origenLongitud = $bindable(''),
    origenDireccion = $bindable(''),
    destinoLatitud = $bindable(''),
    destinoLongitud = $bindable(''),
    destinoDireccion = $bindable(''),
    modo = 'origen-destino',
    etiquetaOrigen = 'Origen',
    etiquetaDestino = 'Destino',
    mostrarMiUbicacion = true
  }: Props = $props();

  const dosPuntos = $derived(modo === 'origen-destino');

  const CENTRO: Leaflet.LatLngExpression = [-34.6037, -58.3816];
  const ESTILO_ORIGEN: Leaflet.CircleMarkerOptions = {
    radius: 9,
    weight: 3,
    color: '#ffffff',
    fillColor: '#2563eb',
    fillOpacity: 1
  };
  const ESTILO_DESTINO: Leaflet.CircleMarkerOptions = {
    radius: 9,
    weight: 3,
    color: '#ffffff',
    fillColor: '#059669',
    fillOpacity: 1
  };

  let contenedorMapa: HTMLDivElement | null = $state(null);
  let objetivo = $state<PuntoEditable>('origen');
  // Con un solo punto no hay nada que alternar: cualquier estado previo vuelve a `origen`.
  $effect(() => {
    if (!dosPuntos && objetivo !== 'origen') {
      objetivo = 'origen';
    }
  });
  let cargando = $state(true);
  let errorCarga = $state('');
  let mensajeGeo = $state('');
  let geolocalizando = $state(false);
  let listo = $state(false);

  let mapa: Leaflet.Map | null = null;
  let marcadorOrigen: Leaflet.CircleMarker | null = null;
  let marcadorDestino: Leaflet.CircleMarker | null = null;
  let observadorTamano: ResizeObserver | null = null;
  let destruido = false;

  const origenTexto = $derived(textoCoordenadas(origenLatitud, origenLongitud));
  const destinoTexto = $derived(textoCoordenadas(destinoLatitud, destinoLongitud));

  $effect(() => {
    if (!listo) {
      return;
    }
    sincronizarMarcadores(origenLatitud, origenLongitud, destinoLatitud, destinoLongitud);
  });

  onMount(() => {
    let vivo = true;

    void (async () => {
      try {
        const modulo = await import('leaflet');
        const L = ((modulo as unknown as { default?: typeof import('leaflet') }).default ??
          modulo) as typeof import('leaflet');

        if (!vivo || !contenedorMapa) {
          return;
        }

        mapa = L.map(contenedorMapa, {
          center: CENTRO,
          zoom: 12,
          zoomControl: true
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
          maxZoom: 19
        }).addTo(mapa);

        marcadorOrigen = L.circleMarker(CENTRO, ESTILO_ORIGEN)
          .bindTooltip(etiquetaOrigen)
          .addTo(mapa);
        marcadorDestino = L.circleMarker(CENTRO, ESTILO_DESTINO)
          .bindTooltip(etiquetaDestino)
          .addTo(mapa);

        mapa.on('click', alHacerClicEnMapa);

        if (typeof ResizeObserver !== 'undefined') {
          observadorTamano = new ResizeObserver(() => mapa?.invalidateSize());
          observadorTamano.observe(contenedorMapa);
        }

        listo = true;
        sincronizarMarcadores(origenLatitud, origenLongitud, destinoLatitud, destinoLongitud);
        requestAnimationFrame(() => mapa?.invalidateSize());
      } catch {
        if (vivo) {
          errorCarga = 'No pudimos cargar el mapa.';
        }
        limpiarMapa();
      } finally {
        if (vivo) {
          cargando = false;
        }
      }
    })();

    return () => {
      vivo = false;
      destruido = true;
      limpiarMapa();
    };
  });

  function limpiarMapa(): void {
    observadorTamano?.disconnect();
    observadorTamano = null;
    if (mapa) {
      mapa.off('click', alHacerClicEnMapa);
      mapa.remove();
      mapa = null;
    }
    marcadorOrigen = null;
    marcadorDestino = null;
    listo = false;
  }

  function alHacerClicEnMapa(evento: Leaflet.LeafletMouseEvent): void {
    const punto = puntoDesdeCoordenadas(evento.latlng.lat, evento.latlng.lng);
    if (!punto) {
      return;
    }
    if (objetivo === 'origen') {
      origenLatitud = punto.latitud;
      origenLongitud = punto.longitud;
      origenDireccion = '';
    } else {
      destinoLatitud = punto.latitud;
      destinoLongitud = punto.longitud;
      destinoDireccion = '';
    }
  }

  function sincronizarMarcadores(
    latOrigen: string,
    lonOrigen: string,
    latDestino: string,
    lonDestino: string
  ): void {
    if (!mapa) {
      return;
    }
    actualizarMarcador(marcadorOrigen, latOrigen, lonOrigen);
    actualizarMarcador(marcadorDestino, latDestino, lonDestino);
  }

  function actualizarMarcador(
    marcador: Leaflet.CircleMarker | null,
    latitudTexto: string,
    longitudTexto: string
  ): void {
    if (!mapa || !marcador) {
      return;
    }
    const latitud = normalizarCoordenada(latitudTexto);
    const longitud = normalizarCoordenada(longitudTexto);
    const punto =
      latitud !== null && longitud !== null ? puntoDesdeCoordenadas(latitud, longitud) : null;

    if (!punto) {
      if (mapa.hasLayer(marcador)) {
        mapa.removeLayer(marcador);
      }
      return;
    }

    marcador.setLatLng([Number(punto.latitud), Number(punto.longitud)]);
    if (!mapa.hasLayer(marcador)) {
      marcador.addTo(mapa);
    }
  }

  function limpiarPunto(punto: PuntoEditable): void {
    if (punto === 'origen') {
      origenLatitud = '';
      origenLongitud = '';
      origenDireccion = '';
    } else {
      destinoLatitud = '';
      destinoLongitud = '';
      destinoDireccion = '';
    }
  }

  function usarMiUbicacion(): void {
    mensajeGeo = '';
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      mensajeGeo = 'Este dispositivo no ofrece geolocalización. Tocá el mapa para fijar el punto.';
      return;
    }

    geolocalizando = true;
    navigator.geolocation.getCurrentPosition(
      (posicion) => {
        if (destruido) {
          return;
        }
        geolocalizando = false;
        const punto = puntoDesdeCoordenadas(posicion.coords.latitude, posicion.coords.longitude);
        if (!punto) {
          mensajeGeo = 'La ubicación recibida no es válida.';
          return;
        }
        if (objetivo === 'origen') {
          origenLatitud = punto.latitud;
          origenLongitud = punto.longitud;
          origenDireccion = '';
        } else {
          destinoLatitud = punto.latitud;
          destinoLongitud = punto.longitud;
          destinoDireccion = '';
        }
        mapa?.panTo([Number(punto.latitud), Number(punto.longitud)]);
      },
      () => {
        if (destruido) {
          return;
        }
        geolocalizando = false;
        mensajeGeo =
          'No pudimos acceder a tu ubicación. Revisá los permisos del navegador o tocá el mapa '
          + 'para fijar el punto.';
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  }
</script>

<div class="space-y-4">
  <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Punto que edita el mapa">
    <Button
      type="button"
      size="sm"
      variant={objetivo === 'origen' ? 'default' : 'outline'}
      aria-pressed={objetivo === 'origen'}
      onclick={() => (objetivo = 'origen')}
      class={dosPuntos ? '' : 'hidden'}
    >
      <MapPin class="size-4" aria-hidden="true" />
      Editar {etiquetaOrigen.toLocaleLowerCase('es')}
    </Button>
    {#if dosPuntos}
      <Button
        type="button"
        size="sm"
        variant={objetivo === 'destino' ? 'default' : 'outline'}
        aria-pressed={objetivo === 'destino'}
        onclick={() => (objetivo = 'destino')}
      >
        <MapPin class="size-4" aria-hidden="true" />
        Editar {etiquetaDestino.toLocaleLowerCase('es')}
      </Button>
    {/if}
    {#if mostrarMiUbicacion}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onclick={usarMiUbicacion}
        disabled={geolocalizando}
        aria-busy={geolocalizando}
      >
        {#if geolocalizando}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          Buscando ubicación…
        {:else}
          <LocateFixed class="size-4" aria-hidden="true" />
          Usar mi ubicación
        {/if}
      </Button>
    {/if}
  </div>

  <p id="mapa-instrucciones" class="text-xs text-muted-foreground">
    Tocá el mapa para fijar el {(objetivo === 'origen'
      ? etiquetaOrigen
      : etiquetaDestino
    ).toLocaleLowerCase('es')}{dosPuntos
      ? ', o usá una dirección guardada'
      : mostrarMiUbicacion
        ? ', o usá tu ubicación actual'
        : ''}. Datos del mapa: ©
    <a
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noopener noreferrer"
      class="underline underline-offset-2"
    >
      OpenStreetMap contributors
    </a>.
  </p>

  {#if errorCarga}
    <!--
      Si el mapa no carga —sin red, servidor de tiles bloqueado, un navegador que no lo
      soporta— la pantalla no puede quedar sin ninguna forma de fijar un punto. Entonces y
      sólo entonces aparecen los campos de coordenadas: son el camino degradado, no el
      habitual.
    -->
    <div
      role="alert"
      class="space-y-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      <p>{errorCarga}</p>
      <p>Mientras tanto podés cargar las coordenadas a mano:</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="space-y-1">
          <Label for="mapa-origen-latitud">{etiquetaOrigen}: latitud</Label>
          <Input
            id="mapa-origen-latitud"
            inputmode="decimal"
            placeholder="-34.6037"
            bind:value={origenLatitud}
          />
        </div>
        <div class="space-y-1">
          <Label for="mapa-origen-longitud">{etiquetaOrigen}: longitud</Label>
          <Input
            id="mapa-origen-longitud"
            inputmode="decimal"
            placeholder="-58.3816"
            bind:value={origenLongitud}
          />
        </div>
        {#if dosPuntos}
          <div class="space-y-1">
            <Label for="mapa-destino-latitud">{etiquetaDestino}: latitud</Label>
            <Input
              id="mapa-destino-latitud"
              inputmode="decimal"
              placeholder="-34.6158"
              bind:value={destinoLatitud}
            />
          </div>
          <div class="space-y-1">
            <Label for="mapa-destino-longitud">{etiquetaDestino}: longitud</Label>
            <Input
              id="mapa-destino-longitud"
              inputmode="decimal"
              placeholder="-58.4333"
              bind:value={destinoLongitud}
            />
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div class="relative">
      <div
        bind:this={contenedorMapa}
        class="h-72 w-full rounded-lg border bg-muted/30 sm:h-80"
        role="application"
        aria-label={dosPuntos
          ? `Mapa para seleccionar ${etiquetaOrigen.toLocaleLowerCase('es')} y ${etiquetaDestino.toLocaleLowerCase('es')}`
          : `Mapa para seleccionar ${etiquetaOrigen.toLocaleLowerCase('es')}`}
        aria-describedby="mapa-instrucciones"
      ></div>
      {#if cargando}
        <div
          class="absolute inset-0 flex items-center justify-center rounded-lg bg-background/80"
          role="status"
        >
          <span class="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Cargando mapa…
          </span>
        </div>
      {/if}
    </div>
  {/if}

  {#if mensajeGeo}
    <p
      role="alert"
      class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      {mensajeGeo}
    </p>
  {/if}

  <dl class="grid gap-3 text-sm {dosPuntos ? 'sm:grid-cols-2' : ''}">
    <div class="rounded-lg border bg-muted/20 p-3">
      <dt class="text-muted-foreground">{etiquetaOrigen} seleccionado</dt>
      <dd class="flex flex-wrap items-center gap-2">
        <span class="font-mono text-xs">{origenTexto}</span>
        {#if origenTexto !== 'Sin definir'}
          <Button type="button" size="sm" variant="ghost" onclick={() => limpiarPunto('origen')}>
            <Trash2 class="size-3.5" aria-hidden="true" />
            Limpiar
          </Button>
        {/if}
      </dd>
    </div>
    {#if dosPuntos}
      <div class="rounded-lg border bg-muted/20 p-3">
        <dt class="text-muted-foreground">{etiquetaDestino} seleccionado</dt>
        <dd class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-xs">{destinoTexto}</span>
          {#if destinoTexto !== 'Sin definir'}
            <Button type="button" size="sm" variant="ghost" onclick={() => limpiarPunto('destino')}>
              <Trash2 class="size-3.5" aria-hidden="true" />
              Limpiar
            </Button>
          {/if}
        </dd>
      </div>
    {/if}
  </dl>
</div>
