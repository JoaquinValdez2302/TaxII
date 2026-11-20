<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { QueryClientProvider } from '@tanstack/svelte-query';
  import { inicializarSesion, sesion } from '$lib/auth/sesion.svelte.js';
  import { clienteConsultas } from '$lib/query/cliente.js';

  let { children } = $props();

  onMount(() => {
    void inicializarSesion();
  });
</script>

<QueryClientProvider client={clienteConsultas}>
  {#if sesion.inicializada}
    {@render children()}
  {:else}
    <main class="flex min-h-dvh items-center justify-center bg-background px-4">
      <div class="flex flex-col items-center gap-3 text-center">
        <span
          class="size-8 animate-spin rounded-full border-2 border-muted border-t-primary"
          aria-hidden="true"
        ></span>
        <p role="status" class="text-sm text-muted-foreground">Restaurando sesión…</p>
      </div>
    </main>
  {/if}
</QueryClientProvider>
