<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { cn } from '$lib/utils.js';

  type Variante = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
  type Tamano = 'default' | 'sm' | 'lg' | 'icon';

  type Props = HTMLButtonAttributes & {
    variant?: Variante;
    size?: Tamano;
    children?: Snippet;
  };

  let {
    class: clase = '',
    variant = 'default',
    size = 'default',
    type = 'button',
    children,
    ...rest
  }: Props = $props();

  const variantes: Record<Variante, string> = {
    default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
    destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90',
    outline:
      'border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground',
    secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80',
    ghost: 'hover:bg-accent hover:text-accent-foreground',
    link: 'text-primary underline-offset-4 hover:underline'
  };

  const tamanos: Record<Tamano, string> = {
    default: 'h-10 px-4 py-2',
    sm: 'h-9 rounded-md px-3 text-sm',
    lg: 'h-11 rounded-md px-8',
    icon: 'h-10 w-10'
  };

  const clases = $derived(
    cn(
      'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50',
      variantes[variant],
      tamanos[size],
      clase
    )
  );
</script>

<button class={clases} {type} {...rest}>
  {@render children?.()}
</button>
