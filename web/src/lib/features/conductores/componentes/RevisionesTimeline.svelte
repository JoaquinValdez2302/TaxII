<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle } from '@lucide/svelte';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import { detalleDeError, esConductorNoEncontrado, mensajeDeError } from '../errores.js';
  import { opcionesRevisionesConductor } from '../queries.js';
  import EstadoHabilitacionBadge from './EstadoHabilitacionBadge.svelte';

  const consulta = createQuery(() => opcionesRevisionesConductor());
  const revisiones = $derived(consulta.data ?? []);
  const ordenadas = $derived([...revisiones].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)));

  function formatearFecha(valor: string): string {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) {
      return valor;
    }
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(fecha);
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Revisiones administrativas</CardTitle>
    <CardDescription>Historial de decisiones sobre tu perfil y tus vehículos.</CardDescription>
  </CardHeader>
  <CardContent>
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando revisiones…
      </p>
    {:else if consulta.isError && esConductorNoEncontrado(consulta.error)}
      <p class="text-sm text-muted-foreground">
        Las revisiones aparecerán cuando crees tu perfil de conductor.
      </p>
    {:else if consulta.isError}
      <ErrorState
        mensaje={mensajeDeError(consulta.error)}
        detalle={detalleDeError(consulta.error)}
        reintentando={consulta.isFetching}
        onReintentar={() => void consulta.refetch()}
      />
    {:else if ordenadas.length === 0}
      <p class="text-sm text-muted-foreground">
        Todavía no hay revisiones. Un administrador debe revisar tu perfil y tus vehículos.
      </p>
    {:else}
      <ol class="space-y-4" aria-label="Historial de revisiones">
        {#each ordenadas as revision (revision.id)}
          <li class="border-l-2 border-border pl-4">
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <EstadoHabilitacionBadge estado={revision.estadoNuevo} />
              {#if revision.vehiculoId}
                <span class="text-xs text-muted-foreground">
                  Vehículo #{revision.vehiculoId.slice(0, 8)}
                </span>
              {:else}
                <span class="text-xs text-muted-foreground">Perfil del conductor</span>
              {/if}
              <time class="ml-auto text-xs text-muted-foreground" datetime={revision.creadoEn}>
                {formatearFecha(revision.creadoEn)}
              </time>
            </div>
            <p class="mt-1 text-sm">
              {revision.estadoAnterior} → {revision.estadoNuevo}
            </p>
            <p class="text-sm text-muted-foreground">{revision.motivo}</p>
          </li>
        {/each}
      </ol>
    {/if}
  </CardContent>
</Card>
