<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import AppLayout from '../routes/(app)/+layout.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <AppLayout>
    <p>Contenido protegido</p>
  </AppLayout>
</QueryClientProvider>
