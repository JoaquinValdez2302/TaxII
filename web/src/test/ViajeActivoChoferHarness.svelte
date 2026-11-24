<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import ViajeActivoChoferPage from '../routes/(app)/chofer/viaje/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <ViajeActivoChoferPage />
</QueryClientProvider>
