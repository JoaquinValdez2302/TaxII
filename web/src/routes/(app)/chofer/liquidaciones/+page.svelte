<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ListaMisLiquidaciones from '$lib/features/tarifas/gestion/liquidaciones/componentes/ListaMisLiquidaciones.svelte';
</script>

<svelte:head>
  <title>Mis liquidaciones · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Mis liquidaciones"
    descripcion="Revisá los períodos liquidados y el neto que te corresponde. Sólo vas a ver tus liquidaciones: el servidor toma el conductor del token. El pago es simulado: se registra la referencia y la fecha, pero no hay transferencia real."
  />

  <ListaMisLiquidaciones />
</div>
