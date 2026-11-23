<script lang="ts">
  import { ShieldCheck } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    CLASES_ESTADO_USUARIO,
    CLASES_OPERATIVO,
    ETIQUETAS_ESTADO_USUARIO,
    ETIQUETAS_OPERATIVO
  } from '$lib/features/admin/estado.js';
  import { formatearFecha } from '$lib/features/admin/formato.js';
  import type { ConductorAdministracion } from '$lib/features/admin/tipos.js';
  import { cn } from '$lib/utils.js';
  import BadgeHabilitacion from './BadgeHabilitacion.svelte';

  type Props = {
    conductor: ConductorAdministracion;
    revisando?: boolean;
    onRevisar: (conductor: ConductorAdministracion) => void;
  };

  let { conductor, revisando = false, onRevisar }: Props = $props();

  const idTitulo = $derived(`conductor-${conductor.usuarioId}`);
  const nombre = $derived(conductor.nombre ?? 'Conductor sin nombre');
  const vehiculos = $derived(
    conductor.vehiculos === 1 ? '1 vehículo' : `${conductor.vehiculos} vehículos`
  );
  const pendientes = $derived(
    conductor.vehiculosPendientes === 1
      ? '1 pendiente'
      : `${conductor.vehiculosPendientes} pendientes`
  );
</script>

<article
  class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={idTitulo}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <h2 id={idTitulo} class="text-base font-semibold leading-snug break-words">
        {nombre}
      </h2>
      <p class="text-sm break-words text-muted-foreground">
        {conductor.email ?? 'Sin email registrado'}
      </p>
      <p class="text-sm">{conductor.telefono ?? 'Sin teléfono registrado'}</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <BadgeHabilitacion estado={conductor.estadoHabilitacion} />
      <span
        class={cn(
          'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          CLASES_OPERATIVO[conductor.estadoOperativo]
        )}
      >
        {ETIQUETAS_OPERATIVO[conductor.estadoOperativo]}
      </span>
    </div>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Estado de la cuenta</dt>
      <dd class="mt-1">
        {#if conductor.estadoUsuario}
          <span
            class={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
              CLASES_ESTADO_USUARIO[conductor.estadoUsuario]
            )}
          >
            {ETIQUETAS_ESTADO_USUARIO[conductor.estadoUsuario]}
          </span>
        {:else}
          <span class="text-muted-foreground">Sin dato de identidad</span>
        {/if}
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Licencia de conducir</dt>
      <dd
        class={cn(
          'font-medium',
          conductor.licenciaVigente ? 'text-emerald-700' : 'text-destructive'
        )}
      >
        {conductor.licenciaVigente ? 'Vigente' : 'Sin licencia vigente'}
      </dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Vehículos</dt>
      <dd class="font-medium">{vehiculos} · {pendientes}</dd>
    </div>

    <div>
      <dt class="text-muted-foreground">Alta del perfil</dt>
      <dd class="font-medium">
        <time datetime={conductor.creadoEn}>{formatearFecha(conductor.creadoEn)}</time>
      </dd>
    </div>
  </dl>

  {#if conductor.motivoHabilitacion}
    <p class="mt-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <span class="font-medium">Motivo registrado:</span>
      {conductor.motivoHabilitacion}
    </p>
  {/if}

  <div class="mt-auto flex justify-end pt-4">
    <Button
      variant="outline"
      aria-label={`Revisar habilitación de ${nombre}`}
      onclick={() => onRevisar(conductor)}
      disabled={revisando}
    >
      <ShieldCheck class="size-4" aria-hidden="true" />
      Revisar habilitación
    </Button>
  </div>
</article>
