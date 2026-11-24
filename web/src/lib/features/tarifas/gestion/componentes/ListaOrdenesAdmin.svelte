<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, ReceiptText } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, mensajeDeError } from '../errores.js';
  import { saldoReintegrable, vacioOrdenes } from '../estado.js';
  import { formatearImporte, idCorto } from '../formato.js';
  import { usarMutacionReintegrarOrden } from '../mutaciones.js';
  import { opcionesOrdenesAdmin } from '../queries.js';
  import type {
    FiltrosOrdenesAdmin,
    OrdenCobro,
    ReintegroEntrada,
    RespuestaOrdenesAdministracion
  } from '../tipos.js';
  import TarjetaOrdenAdmin from './TarjetaOrdenAdmin.svelte';

  type Props = {
    filtros: FiltrosOrdenesAdmin;
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { filtros, habilitada }: Props = $props();

  const consulta = createInfiniteQuery(() => ({
    ...opcionesOrdenesAdmin(filtros),
    enabled: habilitada
  }));
  const reintegro = usarMutacionReintegrarOrden();

  // Una clave por intención: se conserva si el envío falla y se descarta al confirmar.
  let ordenReintegrando = $state<string | null>(null);
  let claveIdempotencia = $state('');
  let claveDeOrden = $state<string | null>(null);
  let mensajeExito = $state('');

  const paginas = $derived(consulta.data?.pages ?? []);
  // El cursor es un desplazamiento: una orden nueva puede empujar otra a la
  // página siguiente y duplicarla. Las claves de Svelte no admiten repetidos.
  const ordenes = $derived(ordenesUnicas(paginas));
  const total = $derived(paginas[0]?.total ?? null);
  const vacio = $derived(vacioOrdenes(filtros));

  function ordenesUnicas(listado: RespuestaOrdenesAdministracion[]): OrdenCobro[] {
    const resultado: OrdenCobro[] = [];
    for (const orden of listado.flatMap((pagina) => pagina.ordenes)) {
      if (!resultado.some((existente) => existente.id === orden.id)) {
        resultado.push(orden);
      }
    }
    return resultado;
  }

  function abrirReintegro(orden: OrdenCobro): void {
    reintegro.reset();
    mensajeExito = '';
    if (claveDeOrden !== orden.id || !claveIdempotencia) {
      claveIdempotencia = crearClaveIdempotencia();
      claveDeOrden = orden.id;
    }
    ordenReintegrando = orden.id;
  }

  function cancelarReintegro(): void {
    ordenReintegrando = null;
    reintegro.reset();
  }

  function enviarReintegro(orden: OrdenCobro, datos: ReintegroEntrada): void {
    // La misma clave sobrevive a un fallo: si el servidor alcanzó a registrar el
    // reintegro, el reintento devuelve ese resultado en lugar de duplicarlo.
    const clave = claveIdempotencia || crearClaveIdempotencia();
    claveIdempotencia = clave;
    claveDeOrden = orden.id;

    reintegro.mutate(
      { ordenId: orden.id, datos, claveIdempotencia: clave },
      {
        onSuccess: ({ orden: actualizada }) => {
          ordenReintegrando = null;
          claveIdempotencia = '';
          claveDeOrden = null;
          const saldo = saldoReintegrable(actualizada.importe, actualizada.reintegrado);
          const devuelto = formatearImporte(actualizada.reintegrado, actualizada.moneda);
          mensajeExito =
            saldo <= 0
              ? `Reintegro registrado. La orden #${idCorto(actualizada.id)} quedó reintegrada por completo: ${devuelto} devueltos.`
              : `Reintegro registrado. La orden #${idCorto(actualizada.id)} acumula ${devuelto} reintegrados y conserva ${formatearImporte(saldo, actualizada.moneda)} por reintegrar.`;
        }
      }
    );
  }
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando órdenes…"
    descripcion="Estamos consultando el historial financiero."
  />
{:else if consulta.isError && ordenes.length === 0}
  <ErrorState
    titulo="No pudimos cargar las órdenes"
    mensaje={mensajeDeError(consulta.error)}
    detalle={detalleDeError(consulta.error)}
    reintentando={consulta.isFetching}
    onReintentar={() => void consulta.refetch()}
  />
{:else if ordenes.length === 0}
  <EmptyState titulo={vacio.titulo} descripcion={vacio.descripcion} icono={ReceiptText} />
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
      Mostrando {ordenes.length} de {total ?? ordenes.length} órdenes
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

    <ul class="grid gap-4 lg:grid-cols-2" aria-label="Órdenes de cobro">
      {#each ordenes as orden (orden.id)}
        <li>
          <TarjetaOrdenAdmin
            {orden}
            formularioAbierto={ordenReintegrando === orden.id}
            enviando={reintegro.isPending && ordenReintegrando === orden.id}
            error={reintegro.error}
            onAbrirReintegro={abrirReintegro}
            onCancelarReintegro={cancelarReintegro}
            onEnviarReintegro={enviarReintegro}
          />
        </li>
      {/each}
    </ul>

    {#if consulta.isFetchNextPageError}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        <p>No pudimos cargar más órdenes.</p>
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
