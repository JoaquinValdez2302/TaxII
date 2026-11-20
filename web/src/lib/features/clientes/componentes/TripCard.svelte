<script lang="ts">
  import { Star } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import type {
    CalificacionConductor,
    EstadoViaje,
    PuntoDespacho,
    ViajeHistorial
  } from '../tipos.js';

  type Props = {
    viaje: ViajeHistorial;
    calificacion?: CalificacionConductor | null;
    calificando?: boolean;
    onCalificar: () => void;
  };

  let { viaje, calificacion = null, calificando = false, onCalificar }: Props = $props();

  const ETIQUETAS_ESTADO: Record<EstadoViaje, string> = {
    asignado: 'Asignado',
    arribado: 'Conductor arribado',
    en_curso: 'En curso',
    finalizado: 'Finalizado',
    cancelado: 'Cancelado'
  };

  const CLASES_ESTADO: Record<EstadoViaje, string> = {
    asignado: 'border-sky-200 bg-sky-50 text-sky-800',
    arribado: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    en_curso: 'border-amber-200 bg-amber-50 text-amber-900',
    finalizado: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    cancelado: 'border-destructive/30 bg-destructive/10 text-destructive'
  };

  const fecha = $derived(formatearFecha(viaje.finalizadoEn ?? viaje.creadoEn));

  function resumenPunto(punto: PuntoDespacho): string {
    return punto.direccion ?? `${punto.latitud}, ${punto.longitud}`;
  }

  function formatearFecha(valor: string): string {
    const fechaViaje = new Date(valor);
    if (Number.isNaN(fechaViaje.getTime())) {
      return 'Fecha desconocida';
    }
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(fechaViaje);
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    if (segundos < 60) {
      return `${Math.round(segundos)} s`;
    }
    return `${Math.round(segundos / 60)} min`;
  }
</script>

<article class="rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">
        Viaje <span class="font-mono">#{viaje.id.slice(0, 8)}</span>
      </p>
      <h2 class="text-base font-semibold leading-snug sm:text-lg">
        {resumenPunto(viaje.origen)}
        <span class="text-muted-foreground" aria-hidden="true">→</span>
        <span class="sr-only">hacia</span>
        {resumenPunto(viaje.destino)}
      </h2>
    </div>
    <span
      class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO[viaje.estado]}"
    >
      {ETIQUETAS_ESTADO[viaje.estado]}
    </span>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Fecha</dt>
      <dd class="font-medium">{fecha}</dd>
    </div>
    <div class="min-w-0">
      <dt class="text-muted-foreground">Chofer</dt>
      <dd class="break-all font-mono text-xs">{viaje.conductorId}</dd>
    </div>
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
          Sin datos
        {/if}
      </dd>
    </div>
  </dl>

  {#if viaje.estado === 'finalizado'}
    <div class="mt-4 border-t pt-4">
      {#if calificacion}
        <p class="flex flex-wrap items-center gap-1 text-sm">
          <span class="font-medium">Tu calificación:</span>
          {#each Array.from({ length: 5 }, (_, indice) => indice + 1) as estrella (estrella)}
            <Star
              class={estrella <= calificacion.puntaje
                ? 'size-4 fill-current text-amber-500'
                : 'size-4 text-muted-foreground/40'}
              aria-hidden="true"
            />
          {/each}
          <span class="text-muted-foreground">({calificacion.puntaje}/5)</span>
        </p>
        {#if calificacion.comentario}
          <p class="mt-1 text-sm text-muted-foreground">“{calificacion.comentario}”</p>
        {/if}
      {:else}
        <Button
          variant="outline"
          size="sm"
          onclick={onCalificar}
          disabled={calificando}
          aria-expanded={calificando}
        >
          <Star class="size-4" aria-hidden="true" />
          {calificando ? 'Calificando…' : 'Calificar viaje'}
        </Button>
      {/if}
    </div>
  {/if}
</article>
