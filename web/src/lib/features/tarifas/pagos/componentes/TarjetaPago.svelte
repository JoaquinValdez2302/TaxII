<script lang="ts">
  import { ArrowRight, ReceiptText } from '@lucide/svelte';
  import {
    CLASES_ESTADO_ORDEN,
    ETIQUETAS_ESTADO_ORDEN,
    ETIQUETAS_MOTIVO_ESTADO,
    ETIQUETAS_TIPO_ORDEN
  } from '../../estado.js';
  import { formatearFecha, formatearImporte, idCorto } from '../../formato.js';
  import type { OrdenCobro } from '../../tipos.js';

  type Props = {
    orden: OrdenCobro;
  };

  let { orden }: Props = $props();

  const importe = $derived(formatearImporte(orden.importe, orden.moneda));
  const reintegrado = $derived(
    orden.reintegrado > 0 ? formatearImporte(orden.reintegrado, orden.moneda) : null
  );
</script>

<article class="rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">
        Pago <span class="font-mono" title={orden.id}>#{idCorto(orden.id)}</span>
      </p>
      <h2 class="flex items-center gap-2 text-base font-semibold">
        <ReceiptText class="size-4 text-muted-foreground" aria-hidden="true" />
        {importe}
      </h2>
      <p class="text-sm text-muted-foreground">{ETIQUETAS_TIPO_ORDEN[orden.tipo]}</p>
    </div>
    <span
      class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO_ORDEN[
        orden.estado
      ]}"
    >
      {ETIQUETAS_ESTADO_ORDEN[orden.estado]}
    </span>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Creado</dt>
      <dd class="font-medium">{formatearFecha(orden.creadoEn)}</dd>
    </div>
    {#if orden.capturadoEn}
      <div>
        <dt class="text-muted-foreground">Cobrado</dt>
        <dd class="font-medium">{formatearFecha(orden.capturadoEn)}</dd>
      </div>
    {/if}
    {#if orden.motivoEstado}
      <div>
        <dt class="text-muted-foreground">Detalle</dt>
        <dd class="font-medium">{ETIQUETAS_MOTIVO_ESTADO[orden.motivoEstado]}</dd>
      </div>
    {/if}
    {#if reintegrado}
      <div>
        <dt class="text-muted-foreground">Reintegrado</dt>
        <dd class="font-medium">{reintegrado}</dd>
      </div>
    {/if}
  </dl>

  {#if orden.viajeId}
    <div class="mt-4 flex justify-end">
      <a
        href={`/pasajero/viaje/${orden.viajeId}`}
        class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Ver viaje
        <ArrowRight class="size-4" aria-hidden="true" />
      </a>
    </div>
  {/if}
</article>
