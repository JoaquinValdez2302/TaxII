<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import DocumentosPage from '../routes/(app)/chofer/documentos/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <DocumentosPage />
</QueryClientProvider>
