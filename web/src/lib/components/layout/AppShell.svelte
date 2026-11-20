<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Route } from '@lucide/svelte';
  import type { Usuario } from '$lib/api/tipos.js';
  import { rutaInicioPorRol } from '$lib/auth/rutas.js';
  import MobileNav from './MobileNav.svelte';
  import Sidebar from './Sidebar.svelte';
  import UserMenu from './UserMenu.svelte';
  import { navegacionParaRol } from './navegacion.js';

  type Props = {
    usuario: Usuario;
    cerrando?: boolean;
    onSalir: () => void | Promise<void>;
    children?: Snippet;
  };

  let { usuario, cerrando = false, onSalir, children }: Props = $props();

  const items = $derived(navegacionParaRol(usuario.rol));
  const inicio = $derived(rutaInicioPorRol(usuario.rol));
</script>

<a
  href="#contenido-principal"
  class="sr-only rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
>
  Saltar al contenido
</a>

<div class="min-h-dvh bg-background">
  <Sidebar {usuario} {items} />

  <div class="lg:pl-72">
    <header
      class="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur sm:px-6 lg:px-8"
    >
      <a href={inicio} class="flex items-center gap-2 lg:hidden" aria-label="Ir al inicio">
        <span
          class="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"
          aria-hidden="true"
        >
          <Route class="size-4" />
        </span>
        <span class="font-semibold tracking-tight">TaxII</span>
      </a>

      <div class="ml-auto">
        <UserMenu {usuario} {cerrando} {onSalir} />
      </div>
    </header>

    <main
      id="contenido-principal"
      class="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-10"
    >
      {@render children?.()}
    </main>
  </div>

  <MobileNav {items} />
</div>
