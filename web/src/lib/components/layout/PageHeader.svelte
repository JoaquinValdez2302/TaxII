<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '$lib/utils.js';

  type Props = {
    titulo: string;
    descripcion?: string;
    class?: string;
    children?: Snippet;
  };

  let { titulo, descripcion, class: clase = '', children }: Props = $props();
</script>

<div class={cn('flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between', clase)}>
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{titulo}</h1>
    {#if descripcion}
      <p class="max-w-2xl text-sm text-muted-foreground">{descripcion}</p>
    {/if}
  </div>
  {#if children}
    <div class="flex shrink-0 flex-wrap items-center gap-2">{@render children()}</div>
  {/if}
</div>
