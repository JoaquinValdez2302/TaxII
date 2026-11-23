<script lang="ts">
  import { ShieldCheck } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    ETIQUETAS_DOCUMENTO,
    ETIQUETAS_TIPO_VEHICULO,
    etiquetaVigencia
  } from '$lib/features/admin/estado.js';
  import { formatearFecha } from '$lib/features/admin/formato.js';
  import type { VehiculoAdministracion } from '$lib/features/admin/tipos.js';
  import { cn } from '$lib/utils.js';
  import BadgeHabilitacion from './BadgeHabilitacion.svelte';

  type Props = {
    vehiculo: VehiculoAdministracion;
    revisando?: boolean;
    onRevisar: (vehiculo: VehiculoAdministracion) => void;
  };

  let { vehiculo, revisando = false, onRevisar }: Props = $props();

  const idTitulo = $derived(`vehiculo-${vehiculo.id}`);
  const plazas = $derived(
    vehiculo.capacidadPasajeros === 1 ? '1 plaza' : `${vehiculo.capacidadPasajeros} plazas`
  );

  const documentos = $derived([
    { etiqueta: ETIQUETAS_DOCUMENTO.licencia, vigente: vehiculo.licenciaVigente },
    { etiqueta: ETIQUETAS_DOCUMENTO.seguro, vigente: vehiculo.seguroVigente },
    { etiqueta: ETIQUETAS_DOCUMENTO.cedula, vigente: vehiculo.cedulaVigente },
    { etiqueta: ETIQUETAS_DOCUMENTO.completa, vigente: vehiculo.documentacionCompleta }
  ]);
</script>

<article
  class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={idTitulo}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <h2 id={idTitulo} class="text-base font-semibold leading-snug">
        {vehiculo.patente}
      </h2>
      <p class="text-sm break-words text-muted-foreground">
        {vehiculo.marca}
        {vehiculo.modelo} · {vehiculo.anio}
      </p>
      <p class="text-sm">
        {ETIQUETAS_TIPO_VEHICULO[vehiculo.tipo]} · {plazas}{vehiculo.accesible
          ? ' · Accesible'
          : ''}
      </p>
    </div>

    <BadgeHabilitacion estado={vehiculo.estadoHabilitacion} />
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Conductor</dt>
      <dd class="font-medium break-words">
        {vehiculo.conductorNombre ?? 'Conductor sin nombre registrado'}
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Alta del vehículo</dt>
      <dd class="font-medium">
        <time datetime={vehiculo.creadoEn}>{formatearFecha(vehiculo.creadoEn)}</time>
      </dd>
    </div>
  </dl>

  <ul class="mt-3 flex flex-wrap gap-2" aria-label="Vigencia de la documentación">
    {#each documentos as documento (documento.etiqueta)}
      <li
        class={cn(
          'rounded-full border px-2 py-0.5 text-xs font-medium',
          documento.vigente
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-destructive/30 bg-destructive/10 text-destructive'
        )}
      >
        {documento.etiqueta}: {etiquetaVigencia(documento.vigente)}
      </li>
    {/each}
  </ul>

  {#if vehiculo.motivoHabilitacion}
    <p class="mt-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <span class="font-medium">Motivo registrado:</span>
      {vehiculo.motivoHabilitacion}
    </p>
  {/if}

  <div class="mt-auto flex justify-end pt-4">
    <Button
      variant="outline"
      aria-label={`Revisar habilitación de ${vehiculo.patente}`}
      onclick={() => onRevisar(vehiculo)}
      disabled={revisando}
    >
      <ShieldCheck class="size-4" aria-hidden="true" />
      Revisar habilitación
    </Button>
  </div>
</article>
