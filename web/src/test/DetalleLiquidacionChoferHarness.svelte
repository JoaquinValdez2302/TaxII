<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import DetalleLiquidacionChoferPage from '../routes/(app)/chofer/liquidaciones/[id]/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <DetalleLiquidacionChoferPage />
</QueryClientProvider>
