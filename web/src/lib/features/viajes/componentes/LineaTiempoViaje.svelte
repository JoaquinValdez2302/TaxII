<script lang="ts">
  import {
    ETIQUETAS_ESTADO_VIAJE,
    ETIQUETAS_EVENTO_VIAJE,
    type EntradaTimelineViaje
  } from '../eventos.js';

  type Props = {
    eventos: EntradaTimelineViaje[];
  };

  let { eventos }: Props = $props();

  const ordenados = $derived([...eventos].sort((a, b) => a.secuencia - b.secuencia));

  function etiquetaEvento(tipo: string): string {
    return ETIQUETAS_EVENTO_VIAJE[tipo] ?? tipo;
  }

  function transicion(evento: EntradaTimelineViaje): string {
    if (!evento.estadoAnterior || evento.estadoAnterior === evento.estadoNuevo) {
      return ETIQUETAS_ESTADO_VIAJE[evento.estadoNuevo];
    }
    return `${ETIQUETAS_ESTADO_VIAJE[evento.estadoAnterior]} → ${
      ETIQUETAS_ESTADO_VIAJE[evento.estadoNuevo]
    }`;
  }

  function formatearFecha(valor: string): string {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) {
      return valor;
    }
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(fecha);
  }
</script>

<section aria-labelledby="linea-tiempo-viaje" class="rounded-xl border bg-card p-4 shadow-sm">
  <h2 id="linea-tiempo-viaje" class="text-lg font-semibold">Línea de tiempo</h2>

  {#if ordenados.length === 0}
    <p class="mt-2 text-sm text-muted-foreground">
      Los eventos del viaje van a aparecer acá a medida que ocurran.
    </p>
  {:else}
    <ol class="mt-4 space-y-4" aria-live="polite">
      {#each ordenados as evento (evento.secuencia)}
        <li class="relative border-l-2 border-border pl-4">
          <span
            class="absolute -left-1.5 top-1.5 size-3 rounded-full border-2 border-background bg-primary"
            aria-hidden="true"
          ></span>
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <p class="text-sm font-medium">{etiquetaEvento(evento.tipo)}</p>
            <time class="text-xs text-muted-foreground" datetime={evento.creadoEn}>
              {formatearFecha(evento.creadoEn)}
            </time>
          </div>
          <p class="text-sm text-muted-foreground">{transicion(evento)}</p>
          {#if evento.motivo}
            <p class="mt-1 text-sm">Motivo: {evento.motivo}</p>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
</section>
