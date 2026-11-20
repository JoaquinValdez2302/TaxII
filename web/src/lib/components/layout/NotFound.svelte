<script lang="ts">
  import { page } from '$app/state';
  import { SearchX } from '@lucide/svelte';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import { rutaInicioPorRol } from '$lib/auth/rutas.js';

  const destino = $derived(sesion.usuario ? rutaInicioPorRol(sesion.usuario.rol) : '/login');
  const ruta = $derived(page.url.pathname);
</script>

<main
  class="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12 text-center"
>
  <span
    class="mb-4 flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground"
  >
    <SearchX class="size-7" aria-hidden="true" />
  </span>
  <p class="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Error 404</p>
  <h1 class="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Página no encontrada</h1>
  <p class="mt-2 max-w-md text-sm text-muted-foreground">
    La ruta <code class="rounded bg-muted px-1.5 py-0.5 text-xs">{ruta}</code> no existe o ya no está
    disponible.
  </p>
  <a
    href={destino}
    class="mt-6 inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
  >
    {sesion.usuario ? 'Volver a mi inicio' : 'Ir a iniciar sesión'}
  </a>
</main>
