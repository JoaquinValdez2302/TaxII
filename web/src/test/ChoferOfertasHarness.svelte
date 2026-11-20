<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import OfertasConductor from '$lib/features/despacho/componentes/OfertasConductor.svelte';

  let { cliente, intervaloMs }: { cliente: QueryClient; intervaloMs?: number } = $props();
</script>

<QueryClientProvider client={cliente}>
  <OfertasConductor {intervaloMs} />
</QueryClientProvider>
