<script lang="ts">
  import { cn } from '$lib/utils.js';
  import { CLASES_HABILITACION, ETIQUETAS_HABILITACION } from '../estado.js';
  import type { EstadoHabilitacion } from '../tipos.js';

  type Props = {
    estado: EstadoHabilitacion | string;
    class?: string;
  };

  let { estado, class: clase = '' }: Props = $props();

  const etiqueta = $derived(ETIQUETAS_HABILITACION[estado as EstadoHabilitacion] ?? estado);
  const estilo = $derived(
    CLASES_HABILITACION[estado as EstadoHabilitacion] ??
      'border-muted bg-muted text-muted-foreground'
  );
</script>

<span
  class={cn(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
    estilo,
    clase
  )}
>
  {etiqueta}
</span>
