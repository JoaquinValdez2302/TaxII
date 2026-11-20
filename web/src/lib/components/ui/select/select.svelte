<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLSelectAttributes } from 'svelte/elements';
  import { cn } from '$lib/utils.js';

  type Props = HTMLSelectAttributes & {
    class?: string;
    children?: Snippet;
  };

  let { class: clase = '', value = $bindable(''), children, ...rest }: Props = $props();
</script>

<select
  bind:value
  class={cn(
    'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
    clase
  )}
  {...rest}
>
  {@render children?.()}
</select>
