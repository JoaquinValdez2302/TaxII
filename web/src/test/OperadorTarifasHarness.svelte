<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import OperadorTarifasPage from '../routes/(app)/operador/tarifas/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <OperadorTarifasPage />
</QueryClientProvider>
