<script lang="ts">
  import { BadgeDollarSign, ChevronRight, Wallet } from '@lucide/svelte';
  import { cn } from '$lib/utils.js';
  import { formatearFecha, formatearImporte, formatearPeriodo, idCorto } from '../../formato.js';
  import { CLASES_ESTADO_LIQUIDACION, ETIQUETAS_ESTADO_LIQUIDACION } from '../estado.js';
  import type { Liquidacion } from '../tipos.js';

  type Props = {
    liquidacion: Liquidacion;
  };

  let { liquidacion }: Props = $props();

  const ID_TITULO = $derived(`mi-liquidacion-${liquidacion.id}-titulo`);
  const corto = $derived(idCorto(liquidacion.id));
  const bruto = $derived(formatearImporte(liquidacion.totalBruto, liquidacion.moneda));
  const comision = $derived(formatearImporte(liquidacion.comision, liquidacion.moneda));
  const neto = $derived(formatearImporte(liquidacion.totalNeto, liquidacion.moneda));
  const cantidad = $derived(
    liquidacion.cantidadOrdenes === 1 ? '1 orden' : `${liquidacion.cantidadOrdenes} órdenes`
  );
  const detalleHref = $derived(`/chofer/liquidaciones/${encodeURIComponent(liquidacion.id)}`);
</script>

<article
  class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={ID_TITULO}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="flex items-center gap-2 text-xs text-muted-foreground">
        <BadgeDollarSign class="size-4" aria-hidden="true" />
        Liquidación al conductor
      </p>
      <h2 id={ID_TITULO} class="text-base font-semibold">
        Liquidación <span class="font-mono" title={liquidacion.id}>#{corto}</span>
      </h2>
      <p class="text-xl font-semibold">{neto}</p>
      <p class="text-sm text-muted-foreground">Neto para el conductor · {cantidad}</p>
    </div>

    <span
      class={cn(
        'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        CLASES_ESTADO_LIQUIDACION[liquidacion.estado]
      )}
    >
      {ETIQUETAS_ESTADO_LIQUIDACION[liquidacion.estado]}
    </span>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div class="sm:col-span-2">
      <dt class="text-muted-foreground">Período liquidado</dt>
      <dd class="font-medium">
        <time datetime={liquidacion.desde}>
          {formatearPeriodo(liquidacion.desde, liquidacion.hasta)}
        </time>
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Bruto liquidado</dt>
      <dd class="font-medium">{bruto}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Comisión de la plataforma</dt>
      <dd class="font-medium">{comision}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Neto para el conductor</dt>
      <dd class="font-medium">{neto}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Órdenes incluidas</dt>
      <dd class="font-medium">{liquidacion.cantidadOrdenes}</dd>
    </div>

    <div class="sm:col-span-2">
      <dt class="text-muted-foreground">Referencia simulada</dt>
      <dd class="font-mono text-xs break-all">
        {liquidacion.referencia ?? 'Se asigna al confirmar el pago.'}
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Creada</dt>
      <dd class="font-medium">
        <time datetime={liquidacion.creadoEn}>{formatearFecha(liquidacion.creadoEn)}</time>
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Actualizada</dt>
      <dd class="font-medium">
        <time datetime={liquidacion.actualizadoEn}>
          {formatearFecha(liquidacion.actualizadoEn)}
        </time>
      </dd>
    </div>

    {#if liquidacion.liquidadaEn}
      <div>
        <dt class="text-muted-foreground">Liquidada</dt>
        <dd class="font-medium">
          <time datetime={liquidacion.liquidadaEn}>
            {formatearFecha(liquidacion.liquidadaEn)}
          </time>
        </dd>
      </div>
    {/if}
  </dl>

  <div class="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-4">
    <p class="flex items-start gap-2 text-xs text-muted-foreground">
      <Wallet class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      Pago simulado; no hay transferencia real.
    </p>
    <a
      href={detalleHref}
      aria-label={`Ver detalle de la liquidación #${corto}`}
      class="inline-flex min-h-9 items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Ver detalle
      <ChevronRight class="size-4" aria-hidden="true" />
    </a>
  </div>
</article>
