<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE } from '$lib/features/operador/estado.js';
  import { formatearFecha, idCorto, resumenPunto } from '$lib/features/operador/formato.js';
  import type { Viaje } from '$lib/features/operador/tipos.js';
  import BadgeEstado from './BadgeEstado.svelte';

  type Props = {
    viaje: Viaje;
  };

  let { viaje }: Props = $props();
</script>

<article class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">
        Viaje <span class="font-mono" title={viaje.id}>#{idCorto(viaje.id)}</span>
      </p>
      <h2 class="text-base font-semibold leading-snug">
        <span class="block break-words">{resumenPunto(viaje.origen)}</span>
        <span class="flex items-start gap-1 text-sm font-normal text-muted-foreground">
          <span aria-hidden="true">→</span>
          <span class="sr-only">hacia</span>
          <span class="break-words">{resumenPunto(viaje.destino)}</span>
        </span>
      </h2>
    </div>
    <BadgeEstado
      etiqueta={ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
      clase={CLASES_ESTADO_VIAJE[viaje.estado]}
    />
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Creado</dt>
      <dd class="font-medium">{formatearFecha(viaje.creadoEn)}</dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Cliente</dt>
      <dd class="break-all font-mono text-xs" title={viaje.clienteUsuarioId}>
        {idCorto(viaje.clienteUsuarioId)}
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Conductor</dt>
      <dd class="break-all font-mono text-xs" title={viaje.conductorUsuarioId}>
        {idCorto(viaje.conductorUsuarioId)}
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Vehículo</dt>
      <dd class="break-all font-mono text-xs" title={viaje.vehiculoId}>
        {idCorto(viaje.vehiculoId)}
      </dd>
    </div>
  </dl>

  {#if viaje.codigoEmitido || viaje.inicioBloqueado}
    <ul class="mt-3 flex flex-wrap gap-2" aria-label="Indicadores del viaje">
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

  <div class="mt-auto flex justify-end pt-4">
    <a
      href={`/operador/viajes/${viaje.id}`}
      class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Ver detalle
      <ArrowRight class="size-4" aria-hidden="true" />
    </a>
  </div>
</article>
