<script lang="ts">
  import { cn } from '$lib/utils.js';
  import { CLASES_HABILITACION, ETIQUETAS_HABILITACION } from '../estado.js';
  import type { EstadoHabilitacion } from '../tipos.js';

  type Props = {
    estado: EstadoHabilitacion;
    class?: string;
  };

  let { estado, class: clase = '' }: Props = $props();
</script>

<span
  class={cn(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
    CLASES_HABILITACION[estado],
    clase
  )}
>
  {ETIQUETAS_HABILITACION[estado]}
</span>
