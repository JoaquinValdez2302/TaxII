<script lang="ts">
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ListaMetodosPago from '$lib/features/tarifas/metodosPago/componentes/ListaMetodosPago.svelte';
  import ListaPagos from '$lib/features/tarifas/pagos/componentes/ListaPagos.svelte';
  import { cn } from '$lib/utils.js';

  const PESTANAS = ['metodos', 'historial'] as const;
  type Pestana = (typeof PESTANAS)[number];

  let pestana = $state<Pestana>('metodos');
  let botonMetodos = $state<HTMLButtonElement | null>(null);
  let botonHistorial = $state<HTMLButtonElement | null>(null);

  function seleccionarPestana(destino: Pestana): void {
    pestana = destino;
  }

  function alPresionarTecla(evento: KeyboardEvent, actual: Pestana): void {
    const indice = PESTANAS.indexOf(actual);
    let destino: Pestana | null = null;

    if (evento.key === 'ArrowRight') {
      destino = PESTANAS[(indice + 1) % PESTANAS.length];
    } else if (evento.key === 'ArrowLeft') {
      destino = PESTANAS[(indice - 1 + PESTANAS.length) % PESTANAS.length];
    } else if (evento.key === 'Home') {
      destino = PESTANAS[0];
    } else if (evento.key === 'End') {
      destino = PESTANAS[PESTANAS.length - 1];
    }

    if (!destino) {
      return;
    }

    evento.preventDefault();
    seleccionarPestana(destino);
    (destino === 'metodos' ? botonMetodos : botonHistorial)?.focus();
  }
</script>

<svelte:head>
  <title>Pagos · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Pagos"
    descripcion="Administrá tus métodos de pago y consultá el historial de cobros de tus viajes. La pasarela es simulada: no se guardan datos reales de tarjetas."
  />

  <div
    role="tablist"
    aria-label="Secciones de pagos"
    class="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-1"
  >
    <button
      type="button"
      role="tab"
      id="pestana-metodos"
      aria-selected={pestana === 'metodos'}
      aria-controls="panel-metodos"
      tabindex={pestana === 'metodos' ? 0 : -1}
      bind:this={botonMetodos}
      onclick={() => seleccionarPestana('metodos')}
      onkeydown={(evento) => alPresionarTecla(evento, 'metodos')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'metodos'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Métodos
    </button>
    <button
      type="button"
      role="tab"
      id="pestana-historial"
      aria-selected={pestana === 'historial'}
      aria-controls="panel-historial"
      tabindex={pestana === 'historial' ? 0 : -1}
      bind:this={botonHistorial}
      onclick={() => seleccionarPestana('historial')}
      onkeydown={(evento) => alPresionarTecla(evento, 'historial')}
      class={cn(
        'rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        pestana === 'historial'
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      Historial
    </button>
  </div>

  <div
    id="panel-metodos"
    role="tabpanel"
    aria-labelledby="pestana-metodos"
    tabindex="0"
    hidden={pestana !== 'metodos'}
    class="space-y-4"
  >
    <ListaMetodosPago habilitada={pestana === 'metodos'} />
  </div>

  <div
    id="panel-historial"
    role="tabpanel"
    aria-labelledby="pestana-historial"
    tabindex="0"
    hidden={pestana !== 'historial'}
    class="space-y-4"
  >
    <ListaPagos habilitada={pestana === 'historial'} />
  </div>
</div>
