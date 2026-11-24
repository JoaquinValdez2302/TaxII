<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ListaHistorialConductor from '$lib/features/conductores/componentes/ListaHistorialConductor.svelte';
</script>

<svelte:head>
  <title>Historial de viajes · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Historial de viajes"
    descripcion="Revisá los viajes que realizaste como chofer, con su recorrido, sus fechas y el pasajero principal. La lista se carga por páginas: no incluye un total general."
  />

  <ListaHistorialConductor />
</div>
