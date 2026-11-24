<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import CompartidosPage from '../routes/(app)/pasajero/compartidos/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <CompartidosPage />
</QueryClientProvider>
