<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import ViajePage from '../routes/(app)/pasajero/viaje/[id]/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <ViajePage />
</QueryClientProvider>
