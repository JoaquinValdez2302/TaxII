<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Inbox } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';

  type Props = {
    titulo: string;
    descripcion?: string;
    icono?: LucideIcon;
    children?: Snippet;
  };

  let { titulo, descripcion, icono: Icono = Inbox, children }: Props = $props();
</script>

<div
  class="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/30 px-6 py-12 text-center"
>
  <span
    class="mb-3 flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground"
  >
    <Icono class="size-5" aria-hidden="true" />
  </span>
  <h2 class="text-base font-semibold">{titulo}</h2>
  {#if descripcion}
    <p class="mt-1 max-w-md text-sm text-muted-foreground">{descripcion}</p>
  {/if}
  {#if children}
    <div class="mt-4">{@render children()}</div>
  {/if}
</div>
