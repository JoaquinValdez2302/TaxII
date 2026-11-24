<script lang="ts">
  import { ReceiptText } from '@lucide/svelte';
  import {
    CLASES_ESTADO_ORDEN,
    ETIQUETAS_ESTADO_ORDEN,
    ETIQUETAS_MOTIVO_ESTADO,
    ETIQUETAS_TIPO_ORDEN_VIAJE
  } from '../../estado.js';
  import { formatearFecha, formatearImporte } from '../../formato.js';
  import type { OrdenCobro } from '../../tipos.js';
  import FormularioPagoOrden from './FormularioPagoOrden.svelte';

  type Props = {
    orden: OrdenCobro;
    /** Esta orden es la que se está pagando. */
    pagando: boolean;
    /** Hay un pago en curso: se bloquea el formulario. */
    bloqueado: boolean;
    errorPago?: {
      mensaje: string;
      detalle?: string;
      sinMetodoPago?: boolean;
    } | null;
    onPagar: (metodoPagoId: string) => void;
  };

  let { orden, pagando, bloqueado, errorPago = null, onPagar }: Props = $props();

  const importe = $derived(formatearImporte(orden.importe, orden.moneda));
  const reintegrado = $derived(
    orden.reintegrado > 0 ? formatearImporte(orden.reintegrado, orden.moneda) : null
  );
  const pendiente = $derived(orden.estado === 'pendiente');
</script>

<article class="rounded-lg border bg-muted/10 p-4">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="flex items-center gap-2 text-sm font-medium">
        <ReceiptText class="size-4 text-muted-foreground" aria-hidden="true" />
        {ETIQUETAS_TIPO_ORDEN_VIAJE[orden.tipo]}
      </p>
      <p class="text-lg font-semibold">{importe}</p>
      <p class="text-xs text-muted-foreground">Creada el {formatearFecha(orden.creadoEn)}</p>
    </div>
    <span
      class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {CLASES_ESTADO_ORDEN[
        orden.estado
      ]}"
    >
      {ETIQUETAS_ESTADO_ORDEN[orden.estado]}
    </span>
  </header>

  <dl class="mt-3 grid gap-2 text-sm sm:grid-cols-2">
    {#if orden.capturadoEn}
      <div>
        <dt class="text-muted-foreground">Cobrada</dt>
        <dd class="font-medium">{formatearFecha(orden.capturadoEn)}</dd>
      </div>
    {/if}
    {#if orden.motivoEstado}
      <div>
        <dt class="text-muted-foreground">Último intento</dt>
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

  {#if errorPago}
    <div
      role="alert"
      class="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      <p>{errorPago.mensaje}</p>
      {#if errorPago.detalle}
        <p class="mt-1 text-xs text-destructive/80">{errorPago.detalle}</p>
      {/if}
      {#if errorPago.sinMetodoPago}
        <a
          href="/pasajero/pagos"
          class="mt-2 inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/30 bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Agregar método de pago
        </a>
      {/if}
    </div>
  {/if}

  {#if pendiente}
    <div class="mt-4 border-t pt-4">
      <FormularioPagoOrden
        ordenId={orden.id}
        metodoPagoId={orden.metodoPagoId}
        {pagando}
        {bloqueado}
        {onPagar}
      />
    </div>
  {:else if orden.estado === 'autorizada' && orden.motivoEstado === 'CAPTURA_NO_DISPONIBLE'}
    <p class="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      La autorización quedó registrada pero la captura no se completó. No vuelvas a pagar: la orden
      queda para conciliación.
    </p>
  {/if}
</article>
