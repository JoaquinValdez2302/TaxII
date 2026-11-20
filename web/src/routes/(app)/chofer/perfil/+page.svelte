<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import PerfilConductorSeccion from '$lib/features/conductores/componentes/PerfilConductorSeccion.svelte';
  import RevisionesTimeline from '$lib/features/conductores/componentes/RevisionesTimeline.svelte';
</script>

<svelte:head>
  <title>Perfil del chofer · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Perfil del chofer"
    descripcion="Completá tus datos personales y seguí el estado de habilitación administrativa."
  />

  <PerfilConductorSeccion />
  <RevisionesTimeline />
</div>
