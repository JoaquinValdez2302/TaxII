<script lang="ts">
  import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
  import EsperaAsignacion from '$lib/features/despacho/componentes/EsperaAsignacion.svelte';

  type Props = {
    cliente: QueryClient;
    solicitudId: string;
    intervaloMs?: number;
    onReiniciar?: () => void;
  };

  let { cliente, solicitudId, intervaloMs = 50, onReiniciar = () => {} }: Props = $props();
</script>

<QueryClientProvider client={cliente}>
  <EsperaAsignacion {solicitudId} {intervaloMs} {onReiniciar} />
</QueryClientProvider>
