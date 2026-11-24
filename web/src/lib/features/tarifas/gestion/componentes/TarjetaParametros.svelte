<script lang="ts">
  import { BadgeDollarSign } from '@lucide/svelte';
  import { formatearFecha, formatearImporte, formatearPorcentaje, idCorto } from '../formato.js';
  import type { ParametrosTarifarios } from '../tipos.js';

  type Props = {
    parametros: ParametrosTarifarios;
  };

  let { parametros }: Props = $props();

  const ID_TITULO = 'tarjeta-parametros-titulo';

  const totalViaje = $derived([
    ['Base', parametros.viaje.base],
    ['Mínimo', parametros.viaje.minimo],
    ['Por km', parametros.viaje.porKm],
    ['Por minuto', parametros.viaje.porMinuto]
  ] as const);

  const totalCancelacion = $derived([
    ['Base', parametros.cargoCancelacion.base],
    ['Por km', parametros.cargoCancelacion.porKm],
    ['Tope', parametros.cargoCancelacion.maximo]
  ] as const);

  const vigenciaHasta = $derived(
    parametros.vigenteHasta ? formatearFecha(parametros.vigenteHasta) : null
  );
</script>

<article
  class="rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={ID_TITULO}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="flex items-center gap-2 text-xs text-muted-foreground">
        <BadgeDollarSign class="size-4" aria-hidden="true" />
        Versión vigente de los parámetros
      </p>
      <h2 id={ID_TITULO} class="text-lg font-semibold">Versión {parametros.version}</h2>
      <p class="text-sm text-muted-foreground">
        Vigente desde
        <time datetime={parametros.vigenteDesde}>{formatearFecha(parametros.vigenteDesde)}</time>
        {#if parametros.vigenteHasta && vigenciaHasta}
          · hasta <time datetime={parametros.vigenteHasta}>{vigenciaHasta}</time>
        {/if}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span class="rounded-full border bg-muted px-2.5 py-0.5 text-xs font-semibold">
        {parametros.moneda}
      </span>
      <span
        class="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900"
      >
        Comisión {formatearPorcentaje(parametros.comisionPct)}
      </span>
    </div>
  </header>

  <div class="mt-4 grid gap-4 text-sm sm:grid-cols-2">
    <section class="rounded-lg border bg-muted/20 p-3" aria-label="Valores de la tarifa del viaje">
      <h3 class="font-medium">Tarifa del viaje</h3>
      <dl class="mt-2 space-y-1">
        {#each totalViaje as [etiqueta, valor] (etiqueta)}
          <div class="flex items-baseline justify-between gap-3">
            <dt class="text-muted-foreground">{etiqueta}</dt>
            <dd class="font-medium">{formatearImporte(valor, parametros.moneda)}</dd>
          </div>
        {/each}
      </dl>
      <p class="mt-2 text-xs text-muted-foreground">
        El mínimo se deriva de la base del viaje; no se configura por separado.
      </p>
    </section>

    <section
      class="rounded-lg border bg-muted/20 p-3"
      aria-label="Valores del cargo por cancelación"
    >
      <h3 class="font-medium">Cargo por cancelación</h3>
      <dl class="mt-2 space-y-1">
        {#each totalCancelacion as [etiqueta, valor] (etiqueta)}
          <div class="flex items-baseline justify-between gap-3">
            <dt class="text-muted-foreground">{etiqueta}</dt>
            <dd class="font-medium">{formatearImporte(valor, parametros.moneda)}</dd>
          </div>
        {/each}
      </dl>
      <p class="mt-2 text-xs text-muted-foreground">
        El tope limita el cargo final de una cancelación.
      </p>
    </section>
  </div>

  <p class="mt-4 text-xs text-muted-foreground">
    Creada el <time datetime={parametros.creadoEn}>{formatearFecha(parametros.creadoEn)}</time>.
    {#if parametros.creadoPor}
      Por el administrador
      <span class="font-mono" title={parametros.creadoPor}>{idCorto(parametros.creadoPor)}</span>.
    {:else}
      Sin administrador identificado.
    {/if}
    Las cotizaciones ya creadas conservan la versión con la que se calcularon.
  </p>
</article>
