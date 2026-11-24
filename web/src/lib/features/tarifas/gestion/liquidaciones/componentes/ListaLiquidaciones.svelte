<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { BadgeDollarSign, LoaderCircle } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, mensajeDeError } from '../../errores.js';
  import { idCorto } from '../../formato.js';
  import { vacioLiquidaciones } from '../estado.js';
  import { usarMutacionPagarLiquidacion } from '../mutaciones.js';
  import { opcionesLiquidacionesAdmin } from '../queries.js';
  import type { FiltrosLiquidaciones, Liquidacion, RespuestaLiquidaciones } from '../tipos.js';
  import TarjetaLiquidacion from './TarjetaLiquidacion.svelte';

  type Props = {
    filtros: FiltrosLiquidaciones;
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { filtros, habilitada }: Props = $props();

  const consulta = createInfiniteQuery(() => ({
    ...opcionesLiquidacionesAdmin(filtros),
    enabled: habilitada
  }));
  const pago = usarMutacionPagarLiquidacion();

  // Una clave por intención: se conserva si el pago falla y se descarta al confirmar.
  let confirmandoPago = $state<string | null>(null);
  let claveIdempotencia = $state('');
  let claveDeLiquidacion = $state<string | null>(null);
  let mensajeExito = $state('');

  const paginas = $derived(consulta.data?.pages ?? []);
  // El cursor es un desplazamiento: una liquidación nueva puede empujar otra a
  // la página siguiente y duplicarla. Las claves de Svelte no admiten repetidos.
  const liquidaciones = $derived(liquidacionesUnicas(paginas));
  const total = $derived(paginas[0]?.total ?? null);
  const vacio = $derived(vacioLiquidaciones(filtros));

  function liquidacionesUnicas(paginasCargadas: RespuestaLiquidaciones[]): Liquidacion[] {
    const resultado: Liquidacion[] = [];
    for (const liquidacion of paginasCargadas.flatMap((pagina) => pagina.liquidaciones)) {
      if (!resultado.some((existente) => existente.id === liquidacion.id)) {
        resultado.push(liquidacion);
      }
    }
    return resultado;
  }

  function solicitarPago(liquidacion: Liquidacion): void {
    pago.reset();
    mensajeExito = '';
    if (claveDeLiquidacion !== liquidacion.id || !claveIdempotencia) {
      claveIdempotencia = crearClaveIdempotencia();
      claveDeLiquidacion = liquidacion.id;
    }
    confirmandoPago = liquidacion.id;
  }

  function cancelarPago(): void {
    confirmandoPago = null;
    pago.reset();
  }

  function confirmarPago(liquidacion: Liquidacion): void {
    // La misma clave sobrevive a un fallo: si el servidor alcanzó a registrar el
    // pago, el reintento devuelve esa liquidación en lugar de un segundo pago.
    const clave = claveIdempotencia || crearClaveIdempotencia();
    claveIdempotencia = clave;
    claveDeLiquidacion = liquidacion.id;

    pago.mutate(
      { liquidacionId: liquidacion.id, claveIdempotencia: clave },
      {
        onSuccess: ({ liquidacion: actualizada }) => {
          confirmandoPago = null;
          claveIdempotencia = '';
          claveDeLiquidacion = null;
          mensajeExito = `Liquidación #${idCorto(actualizada.id)} pagada. El pago quedó registrado con su referencia simulada.`;
        }
      }
    );
  }
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando liquidaciones…"
    descripcion="Estamos consultando el historial de liquidaciones."
  />
{:else if consulta.isError && liquidaciones.length === 0}
  <ErrorState
    titulo="No pudimos cargar las liquidaciones"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if liquidaciones.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} icono={BadgeDollarSign} />
{:else}
  <div class="space-y-3">
    {#if mensajeExito}
      <p
        role="status"
        class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
      >
        {mensajeExito}
      </p>
    {/if}

    <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
      Mostrando {liquidaciones.length} de {total ?? liquidaciones.length} liquidaciones
    </p>

    {#if consulta.isError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <p>No pudimos actualizar el historial. Se muestran los últimos datos disponibles.</p>
        <Button
          variant="outline"
          size="sm"
          onclick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
        >
          Reintentar actualización
        </Button>
      </div>
    {/if}

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Liquidaciones al conductor">
      {#each liquidaciones as liquidacion (liquidacion.id)}
        <li>
          <TarjetaLiquidacion
            {liquidacion}
            confirmandoPago={confirmandoPago === liquidacion.id}
            pagando={pago.isPending && confirmandoPago === liquidacion.id}
            error={confirmandoPago === liquidacion.id ? pago.error : null}
            onSolicitarPago={solicitarPago}
            onCancelarPago={cancelarPago}
            onConfirmarPago={confirmarPago}
          />
        </li>
      {/each}
    </ul>

    {#if consulta.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más liquidaciones.</p>
        <Button
          variant="outline"
          size="sm"
          onclick={() => void consulta.fetchNextPage()}
          disabled={consulta.isFetchingNextPage}
        >
          Reintentar
        </Button>
      </div>
    {/if}

    {#if consulta.hasNextPage}
      <div class="flex justify-center">
        <Button
          variant="outline"
          onclick={() => void consulta.fetchNextPage()}
          disabled={consulta.isFetchingNextPage}
          aria-busy={consulta.isFetchingNextPage}
        >
          {#if consulta.isFetchingNextPage}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Cargando más…
          {:else}
            Cargar más
          {/if}
        </Button>
      </div>
    {/if}
  </div>
{/if}
