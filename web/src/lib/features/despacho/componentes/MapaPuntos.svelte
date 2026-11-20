<script lang="ts">
  import { onMount } from 'svelte';
  import 'leaflet/dist/leaflet.css';
  import type * as Leaflet from 'leaflet';
  import { LoaderCircle, LocateFixed, MapPin, Trash2 } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { normalizarCoordenada, puntoDesdeCoordenadas, textoCoordenadas } from '../coordenadas.js';

  type PuntoEditable = 'origen' | 'destino';

  type Props = {
    origenLatitud?: string;
    origenLongitud?: string;
    origenDireccion?: string;
    destinoLatitud?: string;
    destinoLongitud?: string;
    destinoDireccion?: string;
  };

  let {
    origenLatitud = $bindable(''),
    origenLongitud = $bindable(''),
    origenDireccion = $bindable(''),
    destinoLatitud = $bindable(''),
    destinoLongitud = $bindable(''),
    destinoDireccion = $bindable('')
  }: Props = $props();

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

        marcadorOrigen = L.circleMarker(CENTRO, ESTILO_ORIGEN).bindTooltip('Origen').addTo(mapa);
        marcadorDestino = L.circleMarker(CENTRO, ESTILO_DESTINO).bindTooltip('Destino').addTo(mapa);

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
          errorCarga =
            'No pudimos cargar el mapa. Podés usar direcciones guardadas o coordenadas manuales.';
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
      mensajeGeo =
        'Este dispositivo no ofrece geolocalización. Podés ingresar las coordenadas manualmente.';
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
          'No pudimos acceder a tu ubicación. Revisá los permisos del navegador o ingresá las coordenadas manualmente.';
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
    >
      <MapPin class="size-4" aria-hidden="true" />
      Editar origen
    </Button>
    <Button
      type="button"
      size="sm"
      variant={objetivo === 'destino' ? 'default' : 'outline'}
      aria-pressed={objetivo === 'destino'}
      onclick={() => (objetivo = 'destino')}
    >
      <MapPin class="size-4" aria-hidden="true" />
      Editar destino
    </Button>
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
  </div>

  <p id="mapa-instrucciones" class="text-xs text-muted-foreground">
    Tocá el mapa para fijar el {objetivo === 'origen' ? 'origen' : 'destino'}. También podés usar
    una dirección guardada o editar las coordenadas manualmente. Datos del mapa: ©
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
    <div
      role="alert"
      class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      {errorCarga}
    </div>
  {:else}
    <div class="relative">
      <div
        bind:this={contenedorMapa}
        class="h-72 w-full rounded-lg border bg-muted/30 sm:h-80"
        role="application"
        aria-label="Mapa para seleccionar origen y destino"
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

  <dl class="grid gap-3 text-sm sm:grid-cols-2">
    <div class="rounded-lg border bg-muted/20 p-3">
      <dt class="text-muted-foreground">Origen seleccionado</dt>
      <dd class="flex flex-wrap items-center gap-2">
        <span class="font-mono text-xs">{origenTexto}</span>
        {#if origenTexto !== 'Sin definir'}
          <Button type="button" size="sm" variant="ghost" onclick={() => limpiarPunto('origen')}>
            <Trash2 class="size-3.5" aria-hidden="true" />
            Limpiar origen
          </Button>
        {/if}
      </dd>
    </div>
    <div class="rounded-lg border bg-muted/20 p-3">
      <dt class="text-muted-foreground">Destino seleccionado</dt>
      <dd class="flex flex-wrap items-center gap-2">
        <span class="font-mono text-xs">{destinoTexto}</span>
        {#if destinoTexto !== 'Sin definir'}
          <Button type="button" size="sm" variant="ghost" onclick={() => limpiarPunto('destino')}>
            <Trash2 class="size-3.5" aria-hidden="true" />
            Limpiar destino
          </Button>
        {/if}
      </dd>
    </div>
  </dl>
</div>
