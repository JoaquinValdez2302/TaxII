<script lang="ts">
  import { Label as LabelPrimitive, type WithoutChild } from 'bits-ui';
  import { cn } from '$lib/utils.js';

  type Props = WithoutChild<LabelPrimitive.RootProps> & {
    class?: string;
  };

  let { class: clase = '', ...rest }: Props = $props();
</script>

<LabelPrimitive.Root
  class={cn(
    'text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
    clase
  )}
  {...rest}
/>
