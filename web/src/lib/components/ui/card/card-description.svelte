<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '$lib/utils.js';

  type Props = HTMLAttributes<HTMLParagraphElement> & { children?: Snippet };

  let { class: clase = '', children, ...rest }: Props = $props();
</script>

<p class={cn('text-sm text-muted-foreground', clase)} {...rest}>
  {@render children?.()}
</p>
