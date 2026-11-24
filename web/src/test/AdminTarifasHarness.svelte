<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import AdminTarifasPage from '../routes/(app)/admin/tarifas/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <AdminTarifasPage />
</QueryClientProvider>
