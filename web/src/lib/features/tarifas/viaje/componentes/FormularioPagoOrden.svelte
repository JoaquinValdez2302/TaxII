<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CreditCard, LoaderCircle } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { mensajeDeError } from '../../errores.js';
  import { etiquetaMetodoPago } from '../../estado.js';
  import { opcionesMetodosPago } from '../../queries.js';

  type Props = {
    ordenId: string;
    /** Método usado o último intentado, para preseleccionarlo si sigue activo. */
    metodoPagoId?: string | null;
    /** Esta orden es la que se está pagando. */
    pagando: boolean;
    /** Hay un pago en curso: se bloquean todos los formularios. */
    bloqueado: boolean;
    onPagar: (metodoPagoId: string) => void;
  };

  let { ordenId, metodoPagoId = null, pagando, bloqueado, onPagar }: Props = $props();

  const consulta = createQuery(() => opcionesMetodosPago());
  const metodos = $derived(consulta.data ?? []);

  let metodoSeleccionado = $state('');

  const metodoInicial = $derived(
    metodos.find((metodo) => metodo.id === metodoPagoId) ??
      metodos.find((metodo) => metodo.predeterminado) ??
      metodos[0] ??
      null
  );

  $effect(() => {
    // Los métodos llegan después del primer render. Se elige el usado antes, el
    // predeterminado o el primero, y se conserva la elección si sigue activa.
    if (metodos.length === 0) {
      metodoSeleccionado = '';
      return;
    }
    if (!metodos.some((metodo) => metodo.id === metodoSeleccionado)) {
      metodoSeleccionado = metodoInicial?.id ?? '';
    }
  });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    if (!metodoSeleccionado || bloqueado) {
      return;
    }
    onPagar(metodoSeleccionado);
  }
</script>

<div class="space-y-3">
  {#if consulta.isPending}
    <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      Cargando métodos de pago…
    </p>
  {:else if consulta.isError}
    <div class="space-y-2">
      <p role="alert" class="text-sm text-destructive">{mensajeDeError(consulta.error)}</p>
      <Button
        variant="outline"
        size="sm"
        onclick={() => void consulta.refetch()}
        disabled={consulta.isFetching}
        aria-busy={consulta.isFetching}
      >
        {consulta.isFetching ? 'Reintentando…' : 'Reintentar'}
      </Button>
    </div>
  {:else if metodos.length === 0}
    <div
      class="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <p class="flex items-center gap-2 font-medium">
        <CreditCard class="size-4" aria-hidden="true" />
        No tenés un método de pago activo
      </p>
      <p>Agregá una tarjeta simulada para pagar esta orden.</p>
      <a
        href="/pasajero/pagos"
        class="inline-flex min-h-10 items-center justify-center rounded-md border border-amber-300 bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Agregar método de pago
      </a>
    </div>
  {:else}
    <form
      class="space-y-3"
      onsubmit={enviar}
      novalidate
      aria-label={`Pagar orden ${ordenId.slice(0, 8)}`}
    >
      <div class="space-y-2">
        <Label for={`metodo-pago-orden-${ordenId}`}>Método de pago</Label>
        <Select
          id={`metodo-pago-orden-${ordenId}`}
          bind:value={metodoSeleccionado}
          disabled={bloqueado}
        >
          {#each metodos as metodo (metodo.id)}
            <option value={metodo.id}>{etiquetaMetodoPago(metodo)}</option>
          {/each}
        </Select>
        <p class="text-xs text-muted-foreground">
          El predeterminado viene elegido; podés cambiarlo antes de pagar.
        </p>
      </div>

      <Button type="submit" disabled={bloqueado || !metodoSeleccionado} aria-busy={pagando}>
        {#if pagando}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          Procesando…
        {:else}
          Pagar
        {/if}
      </Button>
    </form>
  {/if}
</div>
