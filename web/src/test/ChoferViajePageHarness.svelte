<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import ChoferViajePage from '../routes/(app)/chofer/viaje/[id]/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <ChoferViajePage />
</QueryClientProvider>
