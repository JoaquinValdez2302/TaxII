<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn } from '$lib/utils.js';

  type Props = HTMLAttributes<HTMLDivElement> & {
    children?: Snippet;
  };

  let { class: clase = '', children, ...rest }: Props = $props();
</script>

<div class={cn('rounded-xl border bg-card text-card-foreground shadow-sm', clase)} {...rest}>
  {@render children?.()}
</div>
