<script lang="ts">
  import { Check, Copy } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';

  type Props = {
    viajeId: string;
  };

  let { viajeId }: Props = $props();

  const DURACION_AVISO_MS = 4_000;

  let copiado = $state(false);
  let copiaFallida = $state(false);
  let temporizador: ReturnType<typeof setTimeout> | null = null;

  // La aplicación es una SPA, pero el guard mantiene el componente seguro si alguna vez se
  // renderiza en el servidor: ahí no existe `window.location.origin`.
  const enlace = $derived(
    `${
      typeof window === 'undefined' ? '' : window.location.origin
    }/pasajero/compartidos?viaje=${encodeURIComponent(viajeId)}`
  );

  function limpiarAviso(): void {
    if (temporizador !== null) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  }

  /**
   * `navigator.clipboard` no existe en contextos no seguros y puede rechazar el permiso,
   * así que el fallo no se propaga: se muestra el enlace para copiarlo a mano.
   */
  async function copiarEnlace(): Promise<void> {
    limpiarAviso();
    copiado = false;
    copiaFallida = false;

    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('El portapapeles no está disponible.');
      }
      await navigator.clipboard.writeText(enlace);
      copiado = true;
      temporizador = setTimeout(() => {
        copiado = false;
        temporizador = null;
      }, DURACION_AVISO_MS);
    } catch {
      copiaFallida = true;
    }
  }

  onDestroy(limpiarAviso);
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Compartir viaje</CardTitle>
    <CardDescription>
      Pasale este enlace a quien quiera sumarse desde su propia cuenta. Sólo se admiten
      incorporaciones mientras el conductor está asignado o en el punto de origen.
    </CardDescription>
  </CardHeader>
  <CardContent class="space-y-4">
    <div class="space-y-2">
      <p id="etiqueta-enlace-compartir" class="text-sm font-medium">Enlace para compartir</p>
      <code
        aria-labelledby="etiqueta-enlace-compartir"
        class="block select-all break-all rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs"
      >
        {enlace}
      </code>
    </div>

    <div class="space-y-1">
      <p class="text-sm font-medium">Identificador del viaje</p>
      <code class="block break-all font-mono text-xs text-muted-foreground">{viajeId}</code>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onclick={copiarEnlace}>
        <Copy class="size-4" aria-hidden="true" />
        Copiar enlace
      </Button>

      {#if copiado}
        <p role="status" class="flex items-center gap-1 text-sm font-medium text-emerald-700">
          <Check class="size-4" aria-hidden="true" />
          Enlace copiado
        </p>
      {/if}
    </div>

    {#if copiaFallida}
      <p role="status" class="text-sm text-amber-900">Copiá el enlace manualmente</p>
    {/if}
  </CardContent>
</Card>
