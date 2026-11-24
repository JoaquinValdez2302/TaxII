<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { esEstadoTerminal } from '$lib/features/viajes/eventos.js';
  import type { EstadoViaje } from '$lib/features/viajes/tipos.js';
  import {
    detalleDeError,
    esPagoRechazado,
    esSinMetodoPago,
    mensajeDeError
  } from '../../errores.js';
  import { ETIQUETAS_REGLA_REPARTO } from '../../estado.js';
  import { formatearImporte } from '../../formato.js';
  import { usarMutacionPagarOrden } from '../../mutaciones.js';
  import { opcionesOrdenesViaje } from '../../queries.js';
  import type { OrdenCobro } from '../../tipos.js';
  import TarjetaOrdenViaje from './TarjetaOrdenViaje.svelte';

  type Props = {
    viajeId: string;
    /** Estado actual del viaje; el cargo aparece recién al finalizar o cancelar. */
    estadoViaje: EstadoViaje;
  };

  type ErrorPago = {
    ordenId: string;
    mensaje: string;
    detalle?: string;
    sinMetodoPago?: boolean;
  };

  let { viajeId, estadoViaje }: Props = $props();

  const consulta = createQuery(() => ({
    ...opcionesOrdenesViaje(viajeId),
    enabled: Boolean(viajeId)
  }));

  const pagar = usarMutacionPagarOrden();

  let estadoAnterior = untrack(() => estadoViaje);
  let ordenPagando = $state<string | null>(null);
  let mensajeExito = $state('');
  let errorPago = $state<ErrorPago | null>(null);

  // Una clave por orden: un rechazo no la consume y el reintento reutiliza la
  // misma; al capturar con éxito se descarta.
  const clavesPago = new SvelteMap<string, string>();

  const ordenes = $derived(consulta.data?.ordenes ?? []);
  const tarifa = $derived(consulta.data?.tarifa);
  const moneda = $derived(tarifa?.moneda ?? ordenes[0]?.moneda ?? 'ARS');
  const total = $derived(
    tarifa?.importe ?? ordenes.reduce((suma, orden) => suma + orden.importe, 0)
  );
  const reglaReparto = $derived(tarifa?.reglaReparto ?? ordenes[0]?.reglaReparto);
  const cantidadPasajeros = $derived(tarifa?.cantidadPasajeros ?? ordenes.length);

  $effect(() => {
    // El backend registra el cargo antes de responder la finalización o la
    // cancelación, pero el cambio de estado llega por SSE. Refrescamos al pasar
    // a un estado terminal para que la orden aparezca sin recargar la página.
    const actual = estadoViaje;
    if (actual === estadoAnterior) {
      return;
    }
    const previo = estadoAnterior;
    estadoAnterior = actual;
    if (esEstadoTerminal(actual) && !esEstadoTerminal(previo)) {
      void consulta.refetch();
    }
  });

  function alPagar(orden: OrdenCobro, metodoPagoId: string): void {
    pagar.reset();
    mensajeExito = '';
    errorPago = null;
    ordenPagando = orden.id;

    const clave = clavesPago.get(orden.id) ?? crearClaveIdempotencia();
    clavesPago.set(orden.id, clave);

    pagar.mutate(
      { viajeId, ordenId: orden.id, metodoPagoId, claveIdempotencia: clave },
      {
        onSuccess: () => {
          clavesPago.delete(orden.id);
          mensajeExito = 'Pago confirmado.';
        },
        onError: (error) => {
          errorPago = {
            ordenId: orden.id,
            mensaje: mensajeDePago(error),
            detalle: detalleDeError(error),
            sinMetodoPago: esSinMetodoPago(error)
          };
        },
        onSettled: () => {
          ordenPagando = null;
        }
      }
    );
  }

  function mensajeDePago(error: unknown): string {
    if (esPagoRechazado(error)) {
      return 'Pago rechazado; la orden sigue pendiente. Podés reintentar con otro método.';
    }
    return mensajeDeError(error, 'No pudimos procesar el pago. Intentá de nuevo.');
  }
</script>

{#if consulta.isError}
  <Card>
    <CardContent class="space-y-3 pt-6">
      <p
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        No pudimos cargar la tarifa del viaje. {mensajeDeError(consulta.error)}
        {#if detalleDeError(consulta.error)}
          <span class="mt-1 block text-xs text-destructive/80">
            {detalleDeError(consulta.error)}
          </span>
        {/if}
      </p>
      <Button
        variant="outline"
        size="sm"
        onclick={() => void consulta.refetch()}
        disabled={consulta.isFetching}
        aria-busy={consulta.isFetching}
      >
        {consulta.isFetching ? 'Reintentando…' : 'Reintentar'}
      </Button>
    </CardContent>
  </Card>
{:else if consulta.isPending}
  {#if esEstadoTerminal(estadoViaje)}
    <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      Cargando la tarifa del viaje…
    </p>
  {/if}
{:else if ordenes.length === 0}
  {#if estadoViaje === 'finalizado' || estadoViaje === 'cancelado'}
    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Tarifa del viaje</CardTitle>
      </CardHeader>
      <CardContent>
        <p class="text-sm text-muted-foreground">
          {estadoViaje === 'cancelado'
            ? 'Esta cancelación no tuvo cargo.'
            : 'No se generó un cargo para este viaje.'}
        </p>
      </CardContent>
    </Card>
  {/if}
{:else}
  <section aria-labelledby="tarifa-viaje-titulo">
    <Card>
      <CardHeader>
        <CardTitle id="tarifa-viaje-titulo" class="text-lg">Tarifa del viaje</CardTitle>
        <CardDescription>
          Cobro simulado: la pasarela no guarda datos reales de tarjetas.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        {#if mensajeExito}
          <p
            role="status"
            class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            {mensajeExito}
          </p>
        {/if}

        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-sm text-muted-foreground">Total</p>
            <p class="text-2xl font-semibold tracking-tight">{formatearImporte(total, moneda)}</p>
          </div>
          <dl class="grid gap-1 text-sm sm:text-right">
            <div>
              <dt class="inline text-muted-foreground">Pasajeros:</dt>
              <dd class="inline font-medium">{cantidadPasajeros}</dd>
            </div>
            {#if reglaReparto}
              <div>
                <dt class="inline text-muted-foreground">Reparto:</dt>
                <dd class="inline font-medium">{ETIQUETAS_REGLA_REPARTO[reglaReparto]}</dd>
              </div>
            {/if}
            {#if tarifa && tarifa.versionParametros !== null}
              <div>
                <dt class="inline text-muted-foreground">Parámetros:</dt>
                <dd class="inline font-medium">versión {tarifa.versionParametros}</dd>
              </div>
            {/if}
          </dl>
        </div>

        <div class="space-y-3">
          <h3 class="text-sm font-semibold">Órdenes de cobro</h3>
          <ul class="space-y-3" aria-label="Órdenes de cobro del viaje">
            {#each ordenes as orden (orden.id)}
              <li>
                <TarjetaOrdenViaje
                  {orden}
                  pagando={pagar.isPending && ordenPagando === orden.id}
                  bloqueado={pagar.isPending}
                  errorPago={errorPago?.ordenId === orden.id ? errorPago : null}
                  onPagar={(metodoPagoId) => alPagar(orden, metodoPagoId)}
                />
              </li>
            {/each}
          </ul>
        </div>
      </CardContent>
    </Card>
  </section>
{/if}
