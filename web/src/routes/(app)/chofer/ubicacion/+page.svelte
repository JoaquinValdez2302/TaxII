<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ReporteUbicacion from '$lib/features/ubicacion/componentes/ReporteUbicacion.svelte';
</script>

<svelte:head>
  <title>Ubicación · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Mi ubicación"
    descripcion="Reportá tu posición mientras estés conectado para que el despacho pueda encontrarte."
  />

  <ReporteUbicacion />
</div>
