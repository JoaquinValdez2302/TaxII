<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import DocumentosSeccion from '$lib/features/conductores/componentes/DocumentosSeccion.svelte';
</script>

<svelte:head>
  <title>Documentación · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Documentación"
    descripcion="Cargá tu licencia y los documentos de cada vehículo. Las fechas vencidas bloquean la disponibilidad."
  />

  <DocumentosSeccion />
</div>
