<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import CalificacionesChoferPage from '../routes/(app)/chofer/calificaciones/+page.svelte';

  let { cliente }: { cliente: QueryClient } = $props();
</script>

<QueryClientProvider client={cliente}>
  <CalificacionesChoferPage />
</QueryClientProvider>
