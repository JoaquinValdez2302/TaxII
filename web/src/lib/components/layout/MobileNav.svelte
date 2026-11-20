<script lang="ts">
  import { page } from '$app/state';
  import { cn } from '$lib/utils.js';
  import type { ItemNavegacion } from './navegacion.js';

  type Props = {
    items: ItemNavegacion[];
  };

  let { items }: Props = $props();

  const rutaActual = $derived(page.url.pathname);

  function estaActivo(item: ItemNavegacion): boolean {
    if (!item.ruta) {
      return false;
    }
    return rutaActual === item.ruta || rutaActual.startsWith(`${item.ruta}/`);
  }
</script>

<nav
  aria-label="Navegación principal móvil"
  class="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
>
  <ul class="flex items-stretch overflow-x-auto">
    {#each items as item (item.etiqueta)}
      {@const Icono = item.icono}
      <li class="min-w-16 flex-1">
        {#if item.ruta}
          <a
            href={item.ruta}
            aria-current={estaActivo(item) ? 'page' : undefined}
            class={cn(
              'flex min-h-16 flex-col items-center justify-center gap-1 px-2 py-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              estaActivo(item) ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icono class="size-5" aria-hidden="true" />
            <span>{item.etiqueta}</span>
          </a>
        {:else}
          <span
            aria-disabled="true"
            class="flex min-h-16 flex-col items-center justify-center gap-1 px-2 py-2 text-[11px] font-medium text-muted-foreground/50"
          >
            <Icono class="size-5" aria-hidden="true" />
            <span>{item.etiqueta}</span>
            <span class="sr-only">Próximamente</span>
          </span>
        {/if}
      </li>
    {/each}
  </ul>
</nav>
