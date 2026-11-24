<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ListaCalificacionesConductor from '$lib/features/conductores/componentes/ListaCalificacionesConductor.svelte';
</script>

<svelte:head>
  <title>Calificaciones · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Calificaciones"
    descripcion="Calificaciones que registraste a pasajeros al finalizar tus viajes. No incluyen las calificaciones que los pasajeros registran sobre el chofer: la plataforma todavía no expone esa vista."
  />

  <ListaCalificacionesConductor />
</div>
