<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import HistorialChoferPage from '../routes/(app)/chofer/historial/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <HistorialChoferPage />
</QueryClientProvider>
