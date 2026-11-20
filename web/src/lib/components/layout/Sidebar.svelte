<script lang="ts">
  import { page } from '$app/state';
  import { Route } from '@lucide/svelte';
  import type { Usuario } from '$lib/api/tipos.js';
  import { etiquetaRol } from '$lib/auth/guardas.js';
  import { cn } from '$lib/utils.js';
  import type { ItemNavegacion } from './navegacion.js';

  type Props = {
    usuario: Usuario;
    items: ItemNavegacion[];
  };

  let { usuario, items }: Props = $props();

  const rutaActual = $derived(page.url.pathname);

  function estaActivo(item: ItemNavegacion): boolean {
    if (!item.ruta) {
      return false;
    }
    return rutaActual === item.ruta || rutaActual.startsWith(`${item.ruta}/`);
  }
</script>

<aside class="fixed inset-y-0 left-0 hidden w-72 flex-col border-r bg-card lg:flex">
  <div class="flex h-16 items-center gap-3 border-b px-6">
    <span
      class="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"
      aria-hidden="true"
    >
      <Route class="size-5" />
    </span>
    <div>
      <p class="text-lg font-semibold tracking-tight">TaxII</p>
      <p class="text-xs text-muted-foreground">Viajes compartidos</p>
    </div>
  </div>

  <nav aria-label="Navegación principal" class="flex-1 space-y-1 overflow-y-auto p-4">
    {#each items as item (item.etiqueta)}
      {@const Icono = item.icono}
      {#if item.ruta}
        <a
          href={item.ruta}
          aria-current={estaActivo(item) ? 'page' : undefined}
          class={cn(
            'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            estaActivo(item)
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
          )}
        >
          <Icono class="size-5 shrink-0" aria-hidden="true" />
          <span>{item.etiqueta}</span>
        </a>
      {:else}
        <span
          aria-disabled="true"
          class="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground/60"
        >
          <Icono class="size-5 shrink-0" aria-hidden="true" />
          <span>{item.etiqueta}</span>
          <span
            class="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide"
          >
            Pronto
          </span>
        </span>
      {/if}
    {/each}
  </nav>

  <div class="border-t p-4">
    <p class="truncate text-sm font-medium">{usuario.nombre}</p>
    <p class="text-xs text-muted-foreground">{etiquetaRol(usuario.rol)}</p>
  </div>
</aside>
