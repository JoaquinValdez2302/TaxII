<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import LiquidacionesChoferPage from '../routes/(app)/chofer/liquidaciones/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <LiquidacionesChoferPage />
</QueryClientProvider>
