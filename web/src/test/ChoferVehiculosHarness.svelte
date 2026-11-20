<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import VehiculosPage from '../routes/(app)/chofer/vehiculos/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <VehiculosPage />
</QueryClientProvider>
