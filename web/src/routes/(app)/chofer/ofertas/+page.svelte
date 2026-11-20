<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import OfertasConductor from '$lib/features/despacho/componentes/OfertasConductor.svelte';
</script>

<svelte:head>
  <title>Ofertas de viaje · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Ofertas de viaje"
    descripcion="Aceptá o rechazá las ofertas antes de que venzan. La lista se actualiza automáticamente."
  />

  <OfertasConductor />
</div>
