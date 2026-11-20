<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import ReporteUbicacion from '$lib/features/ubicacion/componentes/ReporteUbicacion.svelte';

  let { cliente, intervaloMs }: { cliente: QueryClient; intervaloMs?: number } = $props();
</script>

<QueryClientProvider client={cliente}>
  <ReporteUbicacion {intervaloMs} />
</QueryClientProvider>
