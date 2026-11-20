<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import PedirPage from '../routes/(app)/pasajero/pedir/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <PedirPage />
</QueryClientProvider>
