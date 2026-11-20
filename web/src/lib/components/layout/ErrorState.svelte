<script lang="ts">
  import type { Snippet } from 'svelte';
  import { CircleX, RefreshCw } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';

  type Props = {
    titulo?: string;
    mensaje: string;
    detalle?: string;
    reintentando?: boolean;
    onReintentar?: () => void;
    children?: Snippet;
  };

  let {
    titulo = 'No pudimos cargar la información',
    mensaje,
    detalle,
    reintentando = false,
    onReintentar,
    children
  }: Props = $props();
</script>

<div
  role="alert"
  class="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center"
>
  <span
    class="mb-3 flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive"
  >
    <CircleX class="size-5" aria-hidden="true" />
  </span>
  <h2 class="text-base font-semibold">{titulo}</h2>
  <p class="mt-1 max-w-md text-sm text-muted-foreground">{mensaje}</p>
  {#if detalle}
    <p class="mt-1 text-xs text-muted-foreground/80">{detalle}</p>
  {/if}

  <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
    {#if onReintentar}
      <Button
        variant="outline"
        onclick={onReintentar}
        disabled={reintentando}
        aria-busy={reintentando}
      >
        <RefreshCw class="size-4" aria-hidden="true" />
        {reintentando ? 'Reintentando…' : 'Reintentar'}
      </Button>
    {/if}
    {#if children}
      {@render children()}
    {/if}
  </div>
</div>
