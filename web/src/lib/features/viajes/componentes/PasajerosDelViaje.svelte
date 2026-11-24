<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { RefreshCw, Users } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { formatearImporte } from '$lib/features/tarifas/formato.js';
  import { esErrorNoEncontrado, esErrorProhibido, mensajeDeError } from '../errores.js';
  import { CLASES_ESTADO_PASAJERO, ETIQUETAS_ESTADO_PASAJERO } from '../estado.js';
  import { formatearDistancia, formatearDuracion, idCorto, resumenPunto } from '../formato.js';
  import { opcionesPasajerosViaje } from '../queries.js';
  import type { PasajeroViaje } from '../tipos.js';

  type Props = {
    viajeId: string;
  };

  let { viajeId }: Props = $props();

  const consulta = createQuery(() => opcionesPasajerosViaje(viajeId));

  // El viaje puede existir para el conductor o la operación y no ser visible para este usuario.
  // En ese caso la tarjeta no aporta nada: se oculta en vez de mostrar un error de permisos.
  const oculta = $derived(
    consulta.isError && (esErrorNoEncontrado(consulta.error) || esErrorProhibido(consulta.error))
  );
  const datos = $derived(consulta.data);
  const ocupados = $derived(datos ? datos.capacidadPasajeros - datos.lugaresDisponibles : 0);
  const descripcion = $derived(
    datos
      ? `${ocupados} de ${datos.capacidadPasajeros} lugares ocupados · ${datos.lugaresDisponibles} disponibles`
      : 'Principal y acompañantes del viaje compartido.'
  );

  function etiquetaPasajero(pasajero: PasajeroViaje): string {
    return pasajero.principal ? 'Pasajero principal' : 'Acompañante';
  }

  function clavePasajero(pasajero: PasajeroViaje): string {
    return pasajero.id ?? `principal-${pasajero.clienteUsuarioId}`;
  }

  function clasesEstado(pasajero: PasajeroViaje): string {
    return `rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CLASES_ESTADO_PASAJERO[pasajero.estado]}`;
  }

  function textoDesvio(metros: number): string {
    return `+${formatearDistancia(metros)}`;
  }

  function textoDemora(segundos: number): string {
    return `+${formatearDuracion(segundos)}`;
  }
</script>

{#if !oculta}
  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Pasajeros del viaje</CardTitle>
      <CardDescription>{descripcion}</CardDescription>
    </CardHeader>
    <CardContent class="space-y-3">
      {#if consulta.isPending}
        <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
          <Users class="size-4" aria-hidden="true" />
          Cargando pasajeros…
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
            <RefreshCw class="size-4" aria-hidden="true" />
            {consulta.isFetching ? 'Reintentando…' : 'Reintentar'}
          </Button>
        </div>
      {:else if datos && datos.pasajeros.length === 0}
        <p class="text-sm text-muted-foreground">No hay pasajeros registrados para este viaje.</p>
      {:else if datos}
        <ul class="space-y-3">
          {#each datos.pasajeros as pasajero (clavePasajero(pasajero))}
            <li class="rounded-lg border bg-muted/20 p-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-medium">
                    {etiquetaPasajero(pasajero)}
                    <span
                      class="ml-1 font-mono text-xs text-muted-foreground"
                      title={pasajero.clienteUsuarioId}
                    >
                      {idCorto(pasajero.clienteUsuarioId)}
                    </span>
                  </p>
                  <p class="text-sm text-muted-foreground">
                    {resumenPunto(pasajero.origen)}
                    <span aria-hidden="true">→</span>
                    <span class="sr-only">hacia</span>
                    {resumenPunto(pasajero.destino)}
                  </p>
                </div>
                <span class={clasesEstado(pasajero)}>
                  {ETIQUETAS_ESTADO_PASAJERO[pasajero.estado]}
                </span>
              </div>

              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {#if pasajero.precio}
                  <span>
                    Precio:
                    {formatearImporte(pasajero.precio.importe, pasajero.precio.moneda)}
                  </span>
                {/if}
                {#if pasajero.desvioMetros !== undefined}
                  <span>Desvío {textoDesvio(pasajero.desvioMetros)}</span>
                {/if}
                {#if pasajero.demoraSegundos !== undefined}
                  <span>Demora {textoDemora(pasajero.demoraSegundos)}</span>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </CardContent>
  </Card>
{/if}
