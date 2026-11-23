<script lang="ts">
  import { cn } from '$lib/utils.js';

  type Props = {
    etiqueta: string;
    clase: string;
  };

  let { etiqueta, clase }: Props = $props();
</script>

<span class={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', clase)}>
  {etiqueta}
</span>
