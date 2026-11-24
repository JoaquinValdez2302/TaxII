<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import PagosPage from '../routes/(app)/pasajero/pagos/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <PagosPage />
</QueryClientProvider>
