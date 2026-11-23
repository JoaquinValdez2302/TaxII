<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import OperadorViajePage from '../routes/(app)/operador/viajes/[id]/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <OperadorViajePage />
</QueryClientProvider>
