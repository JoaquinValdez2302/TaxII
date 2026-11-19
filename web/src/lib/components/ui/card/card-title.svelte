<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '$lib/utils.js';

  type Props = HTMLAttributes<HTMLHeadingElement> & { children?: Snippet };

  let { class: clase = '', children, ...rest }: Props = $props();
</script>

<h3 class={cn('text-2xl font-semibold leading-none tracking-tight', clase)} {...rest}>
  {@render children?.()}
</h3>
