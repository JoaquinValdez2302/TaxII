<script lang="ts">
  import { page } from '$app/state';
  import { ArrowLeft } from '@lucide/svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import DetalleLiquidacionChofer from '$lib/features/tarifas/gestion/liquidaciones/componentes/DetalleLiquidacionChofer.svelte';

  const liquidacionId = $derived(page.params.id ?? '');
</script>

<svelte:head>
  <title>Detalle de liquidación · TaxII</title>
</svelte:head>

{#if !liquidacionId}
  <div class="space-y-4">
    <ErrorState
      titulo="Liquidación no encontrada"
      mensaje="La dirección no incluye un identificador de liquidación."
    />
    <a
      href="/chofer/liquidaciones"
      class="inline-flex min-h-10 items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      Volver a mis liquidaciones
    </a>
  </div>
{:else}
  <DetalleLiquidacionChofer {liquidacionId} />
{/if}
