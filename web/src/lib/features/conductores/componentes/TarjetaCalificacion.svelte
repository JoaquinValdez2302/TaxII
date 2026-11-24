<script lang="ts">
  import { Route, Star } from '@lucide/svelte';
  import { descripcionPuntaje, formatearFecha, idCorto } from '../formato.js';
  import type { CalificacionCliente } from '../tipos.js';

  type Props = {
    calificacion: CalificacionCliente;
  };

  const ESTRELLAS = [1, 2, 3, 4, 5] as const;

  let { calificacion }: Props = $props();

  const viajeCorto = $derived(idCorto(calificacion.viajeId));
  const href = $derived(`/chofer/viaje/${encodeURIComponent(calificacion.viajeId)}`);
</script>

<article class="rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">Calificación registrada</p>
      <h2 class="text-base font-semibold">
        Viaje <span class="font-mono" title={calificacion.viajeId}>#{viajeCorto}</span>
      </h2>
    </div>
    <div class="flex items-center gap-2">
      <span
        role="img"
        aria-label={descripcionPuntaje(calificacion.puntaje)}
        class="flex items-center gap-0.5"
      >
        {#each ESTRELLAS as estrella (estrella)}
          <Star
            class={estrella <= calificacion.puntaje
              ? 'size-4 fill-current text-amber-500'
              : 'size-4 text-muted-foreground/40'}
            aria-hidden="true"
          />
        {/each}
      </span>
      <span class="text-xs text-muted-foreground">{calificacion.puntaje} de 5</span>
    </div>
  </header>

  {#if calificacion.comentario}
    <p class="mt-3 text-sm">“{calificacion.comentario}”</p>
  {:else}
    <p class="mt-3 text-sm text-muted-foreground">Sin comentario</p>
  {/if}

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Fecha</dt>
      <dd class="font-medium">
        <time datetime={calificacion.creadoEn}>{formatearFecha(calificacion.creadoEn)}</time>
      </dd>
    </div>
    <div class="min-w-0">
      <dt class="text-muted-foreground">Pasajero</dt>
      <dd class="font-mono text-xs">
        <span title={calificacion.clienteUsuarioId}>#{idCorto(calificacion.clienteUsuarioId)}</span>
      </dd>
    </div>
  </dl>

  <div class="mt-4 border-t pt-4">
    <a
      {href}
      aria-label={`Ver viaje #${viajeCorto}`}
      class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <Route class="size-4" aria-hidden="true" />
      Ver viaje
    </a>
  </div>
</article>
