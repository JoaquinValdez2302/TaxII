<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import VehiculosSeccion from '$lib/features/conductores/componentes/VehiculosSeccion.svelte';
</script>

<svelte:head>
  <title>Mis vehículos · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Mis vehículos"
    descripcion="Registrá autos o motos. Cada vehículo requiere habilitación administrativa y documentación vigente."
  />

  <VehiculosSeccion />
</div>
