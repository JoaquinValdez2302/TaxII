<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { detalleDeError, mensajeDeError } from '../../errores.js';
  import { formatearFecha, formatearImporte, idCorto } from '../../formato.js';
  import { opcionesLiquidacion } from '../queries.js';

  type Props = {
    liquidacionId: string;
  };

  let { liquidacionId }: Props = $props();

  const consulta = createQuery(() => opcionesLiquidacion(liquidacionId));
  const lineas = $derived(consulta.data?.ordenes ?? []);
  const etiqueta = $derived(`Líneas de la liquidación #${idCorto(liquidacionId)}`);
  const etiquetaLineas = $derived(`Órdenes incluidas en la liquidación #${idCorto(liquidacionId)}`);
</script>

<section class="rounded-lg border bg-muted/20 p-3" aria-label={etiqueta}>
  {#if consulta.isPending}
    <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      Cargando líneas…
    </p>
  {:else if consulta.isError}
    <div
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      <div>
        <p>No pudimos cargar las líneas. {mensajeDeError(consulta.error)}</p>
        {#if detalleDeError(consulta.error)}
          <p class="mt-1 text-xs text-destructive/80">{detalleDeError(consulta.error)}</p>
        {/if}
      </div>
      <Button
        variant="outline"
        size="sm"
        onclick={() => void consulta.refetch()}
        disabled={consulta.isFetching}
      >
        Reintentar
      </Button>
    </div>
  {:else if lineas.length === 0}
    <p class="text-sm text-muted-foreground">La liquidación no tiene líneas registradas.</p>
  {:else}
    <ul class="space-y-2" aria-label={etiquetaLineas}>
      {#each lineas as linea (linea.id)}
        <li class="rounded-md border bg-background p-3 text-sm">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <p class="font-mono text-xs text-muted-foreground" title={linea.ordenId}>
              Orden #{idCorto(linea.ordenId)}
            </p>
            <p class="font-semibold">{formatearImporte(linea.importe, linea.moneda)}</p>
          </div>

          <dl class="mt-2 grid gap-1 text-xs sm:grid-cols-2">
            <div class="flex items-baseline justify-between gap-2 sm:justify-start sm:gap-1">
              <dt class="text-muted-foreground">Comisión</dt>
              <dd class="font-medium">{formatearImporte(linea.comision, linea.moneda)}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-2 sm:justify-start sm:gap-1">
              <dt class="text-muted-foreground">Neto</dt>
              <dd class="font-medium">{formatearImporte(linea.neto, linea.moneda)}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-2 sm:justify-start sm:gap-1">
              <dt class="text-muted-foreground">Viaje</dt>
              <dd class="font-mono" title={linea.viajeId ?? undefined}>
                {linea.viajeId ? `#${idCorto(linea.viajeId)}` : 'Sin viaje'}
              </dd>
            </div>
            <div class="flex items-baseline justify-between gap-2 sm:justify-start sm:gap-1">
              <dt class="text-muted-foreground">Capturada</dt>
              <dd class="font-medium">
                {#if linea.capturadoEn}
                  <time datetime={linea.capturadoEn}>{formatearFecha(linea.capturadoEn)}</time>
                {:else}
                  Sin fecha de captura
                {/if}
              </dd>
            </div>
          </dl>
        </li>
      {/each}
    </ul>
  {/if}
</section>
