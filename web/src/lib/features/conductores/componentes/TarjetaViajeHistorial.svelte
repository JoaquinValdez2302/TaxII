<script lang="ts">
  import { Route } from '@lucide/svelte';
  import { cn } from '$lib/utils.js';
  import { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE } from '$lib/features/viajes/estado.js';
  import {
    formatearDistancia,
    formatearDuracion,
    formatearFecha,
    idCorto,
    resumenPunto
  } from '../formato.js';
  import type { ViajeHistorial } from '../tipos.js';

  type Props = {
    viaje: ViajeHistorial;
  };

  let { viaje }: Props = $props();

  const identificador = $derived(idCorto(viaje.id));
  const href = $derived(`/chofer/viaje/${encodeURIComponent(viaje.id)}`);
</script>

<article class="rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">
        Viaje <span class="font-mono" title={viaje.id}>#{identificador}</span>
      </p>
      <h2 class="text-base font-semibold leading-snug sm:text-lg">
        {resumenPunto(viaje.origen)}
        <span class="text-muted-foreground" aria-hidden="true">→</span>
        <span class="sr-only">hacia</span>
        {resumenPunto(viaje.destino)}
      </h2>
    </div>
    <span
      class={cn(
        'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        CLASES_ESTADO_VIAJE[viaje.estado]
      )}
    >
      {ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
    </span>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Creado</dt>
      <dd class="font-medium">
        <time datetime={viaje.creadoEn}>{formatearFecha(viaje.creadoEn)}</time>
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Finalizado</dt>
      <dd class="font-medium">
        {#if viaje.finalizadoEn}
          <time datetime={viaje.finalizadoEn}>{formatearFecha(viaje.finalizadoEn)}</time>
        {:else}
          Sin finalizar
        {/if}
      </dd>
    </div>
    <div class="min-w-0">
      <dt class="text-muted-foreground">Pasajero</dt>
      <dd class="font-mono text-xs">
        <span title={viaje.usuarioId}>#{idCorto(viaje.usuarioId)}</span>
      </dd>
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

  <div class="mt-4 border-t pt-4">
    <a
      {href}
      aria-label={`Ver viaje #${identificador}`}
      class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <Route class="size-4" aria-hidden="true" />
      Ver viaje
    </a>
  </div>
</article>
