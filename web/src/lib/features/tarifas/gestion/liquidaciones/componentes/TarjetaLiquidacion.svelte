<script lang="ts">
  import { BadgeDollarSign, CheckCircle2, LoaderCircle, ReceiptText } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { cn } from '$lib/utils.js';
  import { codigoDeError, detalleDeError, mensajeDeError } from '../../errores.js';
  import { formatearFecha, formatearImporte, formatearPeriodo, idCorto } from '../../formato.js';
  import {
    CLASES_ESTADO_LIQUIDACION,
    ETIQUETAS_ESTADO_LIQUIDACION,
    admitePago
  } from '../estado.js';
  import type { Liquidacion } from '../tipos.js';
  import LineasLiquidacion from './LineasLiquidacion.svelte';

  type Props = {
    liquidacion: Liquidacion;
    confirmandoPago: boolean;
    pagando: boolean;
    error: unknown;
    onSolicitarPago: (liquidacion: Liquidacion) => void;
    onCancelarPago: () => void;
    onConfirmarPago: (liquidacion: Liquidacion) => void;
  };

  let {
    liquidacion,
    confirmandoPago,
    pagando,
    error,
    onSolicitarPago,
    onCancelarPago,
    onConfirmarPago
  }: Props = $props();

  const ID_TITULO = $derived(`liquidacion-${liquidacion.id}-titulo`);
  const ID_LINEAS = $derived(`liquidacion-${liquidacion.id}-lineas`);
  const ID_PAGAR = $derived(`liquidacion-${liquidacion.id}-pagar`);

  let lineasAbiertas = $state(false);

  const corto = $derived(idCorto(liquidacion.id));
  const pagable = $derived(admitePago(liquidacion.estado));
  const comision = $derived(formatearImporte(liquidacion.comision, liquidacion.moneda));
  const bruto = $derived(formatearImporte(liquidacion.totalBruto, liquidacion.moneda));
  const neto = $derived(formatearImporte(liquidacion.totalNeto, liquidacion.moneda));
  const cantidad = $derived(
    liquidacion.cantidadOrdenes === 1 ? '1 orden' : `${liquidacion.cantidadOrdenes} órdenes`
  );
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

    <div class="flex flex-wrap items-center gap-2">
      <span
        class={cn(
          'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          CLASES_ESTADO_LIQUIDACION[liquidacion.estado]
        )}
      >
        {ETIQUETAS_ESTADO_LIQUIDACION[liquidacion.estado]}
      </span>
    </div>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div class="sm:col-span-2">
      <dt class="text-muted-foreground">Conductor</dt>
      <dd class="font-mono text-xs break-all">{liquidacion.conductorUsuarioId}</dd>
    </div>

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

    {#if liquidacion.creadoPor}
      <div>
        <dt class="text-muted-foreground">Creada por</dt>
        <dd class="font-mono text-xs" title={liquidacion.creadoPor}>
          #{idCorto(liquidacion.creadoPor)}
        </dd>
      </div>
    {/if}

    {#if liquidacion.liquidadaPor}
      <div>
        <dt class="text-muted-foreground">Liquidada por</dt>
        <dd class="font-mono text-xs" title={liquidacion.liquidadaPor}>
          #{idCorto(liquidacion.liquidadaPor)}
        </dd>
      </div>
    {/if}
  </dl>

  <div class="mt-4 flex flex-wrap items-center gap-2">
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={lineasAbiertas}
      aria-controls={lineasAbiertas ? ID_LINEAS : undefined}
      onclick={() => (lineasAbiertas = !lineasAbiertas)}
    >
      <ReceiptText class="size-4" aria-hidden="true" />
      {lineasAbiertas ? 'Ocultar líneas' : 'Ver líneas'}
    </Button>
  </div>

  {#if lineasAbiertas}
    <div id={ID_LINEAS} class="mt-3">
      <LineasLiquidacion liquidacionId={liquidacion.id} />
    </div>
  {/if}

  <div class="mt-auto border-t pt-4">
    {#if error}
      <p
        role="alert"
        class="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        {mensajeDeError(error)}
        {#if codigoDeError(error)}
          <span class="mt-1 block font-mono text-xs">{codigoDeError(error)}</span>
        {/if}
        {#if detalleDeError(error)}
          <span class="mt-1 block text-xs text-destructive/80">{detalleDeError(error)}</span>
        {/if}
      </p>
    {/if}

    {#if pagable}
      {#if confirmandoPago}
        <div
          role="group"
          aria-label={`Confirmar pago de la liquidación #${corto}`}
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950"
        >
          <p class="font-medium">¿Pagar la liquidación #{corto}?</p>
          <p class="mt-1">
            El pago es simulado: se registra la referencia y la fecha, pero no hay transferencia
            real.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <Button
              id={ID_PAGAR}
              type="button"
              size="sm"
              onclick={() => onConfirmarPago(liquidacion)}
              disabled={pagando}
              aria-busy={pagando}
            >
              {#if pagando}
                <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                Pagando…
              {:else}
                Confirmar pago
              {/if}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onclick={onCancelarPago}
              disabled={pagando}
            >
              Cancelar
            </Button>
          </div>
        </div>
      {:else}
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-muted-foreground">Neto a pagar: {neto}</p>
          <Button
            id={ID_PAGAR}
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Pagar la liquidación #${corto}`}
            onclick={() => onSolicitarPago(liquidacion)}
          >
            <CheckCircle2 class="size-4" aria-hidden="true" />
            Pagar
          </Button>
        </div>
      {/if}
    {:else}
      <p class="flex items-start gap-2 text-xs text-muted-foreground">
        <CheckCircle2 class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Liquidación pagada de forma simulada. No se realizó ninguna transferencia real.
      </p>
    {/if}
  </div>
</article>
