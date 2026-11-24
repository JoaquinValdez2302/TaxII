<script lang="ts">
  import { ReceiptText, Undo2 } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { cn } from '$lib/utils.js';
  import {
    CLASES_ESTADO_ORDEN,
    admiteReintegro,
    ETIQUETAS_ESTADO_ORDEN,
    ETIQUETAS_MOTIVO_ESTADO,
    ETIQUETAS_TIPO_ORDEN,
    saldoReintegrable
  } from '../estado.js';
  import { formatearFecha, formatearImporte, idCorto } from '../formato.js';
  import type { OrdenCobro, ReintegroEntrada } from '../tipos.js';
  import FormularioReintegro from './FormularioReintegro.svelte';

  type Props = {
    orden: OrdenCobro;
    formularioAbierto: boolean;
    enviando: boolean;
    error: unknown;
    onAbrirReintegro: (orden: OrdenCobro) => void;
    onCancelarReintegro: () => void;
    onEnviarReintegro: (orden: OrdenCobro, datos: ReintegroEntrada) => void;
  };

  let {
    orden,
    formularioAbierto,
    enviando,
    error,
    onAbrirReintegro,
    onCancelarReintegro,
    onEnviarReintegro
  }: Props = $props();

  const ID_TITULO = $derived(`orden-${orden.id}-titulo`);
  const ID_ACCION = $derived(`orden-${orden.id}-reintegrar`);

  const importe = $derived(formatearImporte(orden.importe, orden.moneda));
  const reintegrado = $derived(formatearImporte(orden.reintegrado, orden.moneda));
  const saldo = $derived(saldoReintegrable(orden.importe, orden.reintegrado));
  const comision = $derived(
    orden.comision === null ? null : formatearImporte(orden.comision, orden.moneda)
  );
  const neto = $derived(orden.neto === null ? null : formatearImporte(orden.neto, orden.moneda));
  const reintegrable = $derived(admiteReintegro(orden.estado));
</script>

<article
  class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={ID_TITULO}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="flex items-center gap-2 text-xs text-muted-foreground">
        <ReceiptText class="size-4" aria-hidden="true" />
        Orden de cobro
      </p>
      <h2 id={ID_TITULO} class="text-base font-semibold">
        Orden <span class="font-mono" title={orden.id}>#{idCorto(orden.id)}</span>
      </h2>
      <p class="text-xl font-semibold">{importe}</p>
      <p class="text-sm text-muted-foreground">{ETIQUETAS_TIPO_ORDEN[orden.tipo]}</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span
        class={cn(
          'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          CLASES_ESTADO_ORDEN[orden.estado]
        )}
      >
        {ETIQUETAS_ESTADO_ORDEN[orden.estado]}
      </span>
    </div>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div class="sm:col-span-2">
      <dt class="text-muted-foreground">Pagador</dt>
      <dd class="font-mono text-xs break-all">{orden.usuarioId}</dd>
    </div>

    <div class="sm:col-span-2">
      <dt class="text-muted-foreground">Viaje</dt>
      <dd class="font-mono text-xs break-all">
        {#if orden.viajeId}
          {orden.viajeId}
        {:else}
          Sin viaje asociado (cargo por cancelación)
        {/if}
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Comisión de la plataforma</dt>
      <dd class="font-medium">{comision ?? 'Se calcula al capturar'}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Neto para el conductor</dt>
      <dd class="font-medium">{neto ?? 'Se calcula al capturar'}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Reintegrado</dt>
      <dd class="font-medium">{reintegrado}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Saldo reintegrable</dt>
      <dd class="font-medium">{formatearImporte(saldo, orden.moneda)}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Creada</dt>
      <dd class="font-medium">
        <time datetime={orden.creadoEn}>{formatearFecha(orden.creadoEn)}</time>
      </dd>
    </div>

    {#if orden.capturadoEn}
      <div>
        <dt class="text-muted-foreground">Capturada</dt>
        <dd class="font-medium">
          <time datetime={orden.capturadoEn}>{formatearFecha(orden.capturadoEn)}</time>
        </dd>
      </div>
    {/if}

    <div>
      <dt class="text-muted-foreground">Actualizada</dt>
      <dd class="font-medium">
        <time datetime={orden.actualizadoEn}>{formatearFecha(orden.actualizadoEn)}</time>
      </dd>
    </div>

    {#if orden.motivoEstado}
      <div class="sm:col-span-2">
        <dt class="text-muted-foreground">Motivo del estado</dt>
        <dd class="font-medium">{ETIQUETAS_MOTIVO_ESTADO[orden.motivoEstado]}</dd>
      </div>
    {/if}
  </dl>

  <div class="mt-auto border-t pt-4">
    {#if formularioAbierto}
      <FormularioReintegro
        {orden}
        {enviando}
        {error}
        onEnviar={(datos) => onEnviarReintegro(orden, datos)}
        onCancelar={onCancelarReintegro}
      />
    {:else if reintegrable}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-muted-foreground">
          Saldo reintegrable: {formatearImporte(saldo, orden.moneda)}
        </p>
        <Button
          id={ID_ACCION}
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Reintegrar la orden #${idCorto(orden.id)}`}
          onclick={() => onAbrirReintegro(orden)}
        >
          <Undo2 class="size-4" aria-hidden="true" />
          Reintegrar
        </Button>
      </div>
    {:else}
      <p class="text-xs text-muted-foreground">
        Esta orden no admite reintegros en su estado actual.
      </p>
    {/if}
  </div>
</article>
