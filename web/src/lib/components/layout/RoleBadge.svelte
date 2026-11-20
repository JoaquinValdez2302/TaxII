<script lang="ts">
  import type { Rol } from '$lib/api/tipos.js';
  import { etiquetaRol } from '$lib/auth/guardas.js';
  import { cn } from '$lib/utils.js';

  type Props = {
    rol: Rol;
    class?: string;
  };

  let { rol, class: clase = '' }: Props = $props();

  const estilos: Record<Rol, string> = {
    pasajero: 'border-sky-200 bg-sky-50 text-sky-800',
    chofer: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    operador: 'border-amber-200 bg-amber-50 text-amber-900',
    administrador: 'border-violet-200 bg-violet-50 text-violet-800'
  };
</script>

<span
  class={cn(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
    estilos[rol],
    clase
  )}
>
  {etiquetaRol(rol)}
</span>
