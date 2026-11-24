<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import FormularioIncorporacion from '$lib/features/viajes/componentes/FormularioIncorporacion.svelte';
</script>

<svelte:head>
  <title>Sumarme a un viaje compartido · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Sumarme a un viaje compartido"
    descripcion="Si el pasajero principal te compartió el identificador o el enlace del viaje, pegalo acá y sumate desde tu propia cuenta. El conductor no cambia y el precio se reparte entre todos los pasajeros."
  />

  <FormularioIncorporacion />
</div>
