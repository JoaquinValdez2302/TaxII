<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte';

  export type EstadoConexion = 'conectando' | 'en_vivo' | 'reconectando' | 'cerrado';

  type Props = {
    estado: EstadoConexion;
  };

  let { estado }: Props = $props();

  const TEXTOS: Record<EstadoConexion, string> = {
    conectando: 'Conectando…',
    en_vivo: 'En vivo',
    reconectando: 'Reconectando…',
    cerrado: 'Conexión cerrada'
  };
</script>

<span
  role="status"
  class="inline-flex items-center gap-2 rounded-full border bg-background px-2.5 py-1 text-xs font-medium"
>
  {#if estado === 'conectando' || estado === 'reconectando'}
    <LoaderCircle class="size-3.5 animate-spin text-amber-600" aria-hidden="true" />
    <span class="text-amber-800">{TEXTOS[estado]}</span>
  {:else if estado === 'en_vivo'}
    <span class="relative flex size-2" aria-hidden="true">
      <span
        class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75"
      ></span>
      <span class="relative inline-flex size-2 rounded-full bg-emerald-500"></span>
    </span>
    <span class="text-emerald-800">{TEXTOS[estado]}</span>
  {:else}
    <span class="size-2 rounded-full bg-muted-foreground/40" aria-hidden="true"></span>
    <span class="text-muted-foreground">{TEXTOS[estado]}</span>
  {/if}
</span>
