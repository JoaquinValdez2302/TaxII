<script lang="ts">
  import { page } from '$app/state';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import { rutaInicioPorRol } from '$lib/auth/rutas.js';

  const destino = $derived(sesion.usuario ? rutaInicioPorRol(sesion.usuario.rol) : '/login');
  const mensaje = $derived(page.error?.message ?? 'Ocurrió un error inesperado.');
</script>

<svelte:head>
  <title>Error · TaxII</title>
</svelte:head>

<main
  class="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12 text-center"
>
  <p class="text-sm font-semibold uppercase tracking-widest text-muted-foreground">
    Error {page.status}
  </p>
  <h1 class="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Algo salió mal</h1>
  <p class="mt-2 max-w-md text-sm text-muted-foreground">{mensaje}</p>
  <div class="mt-6 flex flex-wrap items-center justify-center gap-2">
    <a
      href={destino}
      class="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {sesion.usuario ? 'Volver a mi inicio' : 'Ir a iniciar sesión'}
    </a>
    <button
      type="button"
      class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      onclick={() => window.location.reload()}
    >
      Recargar
    </button>
  </div>
</main>
