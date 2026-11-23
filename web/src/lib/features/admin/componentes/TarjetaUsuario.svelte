<script lang="ts">
  import { tick } from 'svelte';
  import { Ban, LoaderCircle, RotateCcw } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    CLASES_ESTADO_CUENTA,
    CLASES_ROL,
    ETIQUETAS_ESTADO_CUENTA,
    ETIQUETAS_ROL
  } from '$lib/features/admin/estado.js';
  import { formatearFecha } from '$lib/features/admin/formato.js';
  import type { EstadoCuentaUsuario, UsuarioAdministracion } from '$lib/features/admin/tipos.js';
  import { cn } from '$lib/utils.js';

  type Props = {
    usuario: UsuarioAdministracion;
    esUsuarioActual: boolean;
    cambiando: boolean;
    onCambiarEstado: (usuario: UsuarioAdministracion, estado: EstadoCuentaUsuario) => void;
  };

  let { usuario, esUsuarioActual, cambiando, onCambiarEstado }: Props = $props();

  let confirmando = $state(false);

  const idTitulo = $derived(`usuario-${usuario.id}-titulo`);
  const idAccion = $derived(`usuario-${usuario.id}-accion`);
  const idConfirmar = $derived(`usuario-${usuario.id}-confirmar`);
  const idNotaBloqueo = $derived(`usuario-${usuario.id}-nota-bloqueo`);

  const destino = $derived<EstadoCuentaUsuario>(
    usuario.estado === 'activo' ? 'bloqueado' : 'activo'
  );
  const etiquetaAccion = $derived(destino === 'bloqueado' ? 'Bloquear' : 'Reactivar');
  const etiquetaConfirmar = $derived(
    destino === 'bloqueado' ? 'Confirmar bloqueo' : 'Confirmar reactivación'
  );
  const ariaAccion = $derived(`${etiquetaAccion} la cuenta de ${usuario.nombre}`);
  const ariaConfirmacion = $derived(
    `${etiquetaAccion} la cuenta de ${usuario.nombre}: confirmación`
  );
  const pregunta = $derived(
    destino === 'bloqueado'
      ? `¿Bloquear la cuenta de ${usuario.nombre}? Se revocan sus sesiones activas y no podrá iniciar sesión.`
      : `¿Reactivar la cuenta de ${usuario.nombre}? Podrá iniciar sesión de nuevo.`
  );
  const bloqueoPropio = $derived(esUsuarioActual && usuario.estado === 'activo');

  async function abrirConfirmacion(): Promise<void> {
    confirmando = true;
    await tick();
    document.getElementById(idConfirmar)?.focus();
  }

  async function cancelar(): Promise<void> {
    confirmando = false;
    await tick();
    document.getElementById(idAccion)?.focus();
  }

  async function confirmar(): Promise<void> {
    confirmando = false;
    onCambiarEstado(usuario, destino);
    await tick();
    document.getElementById(idAccion)?.focus();
  }
</script>

<article
  class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
  aria-labelledby={idTitulo}
>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <h2 id={idTitulo} class="text-base font-semibold leading-snug break-words">
        {usuario.nombre}
      </h2>
      <p class="text-sm break-all text-muted-foreground">{usuario.email}</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span
        class={cn(
          'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          CLASES_ROL[usuario.rol]
        )}
      >
        {ETIQUETAS_ROL[usuario.rol]}
      </span>
      <span
        class={cn(
          'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          CLASES_ESTADO_CUENTA[usuario.estado]
        )}
      >
        {ETIQUETAS_ESTADO_CUENTA[usuario.estado]}
      </span>
    </div>
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Rol asignado</dt>
      <dd class="font-medium">{ETIQUETAS_ROL[usuario.rol]}</dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Alta de la cuenta</dt>
      <dd class="font-medium">
        <time datetime={usuario.creadoEn}>{formatearFecha(usuario.creadoEn)}</time>
      </dd>
    </div>
  </dl>

  <div class="mt-auto flex flex-col items-end gap-2 pt-4">
    {#if confirmando}
      <div
        role="group"
        aria-label={ariaConfirmacion}
        class="w-full rounded-md border bg-muted/30 px-3 py-2"
      >
        <p class="text-sm">{pregunta}</p>
        <div class="mt-2 flex flex-wrap justify-end gap-2">
          <Button
            id={idConfirmar}
            type="button"
            size="sm"
            variant={destino === 'bloqueado' ? 'destructive' : 'default'}
            onclick={confirmar}
            disabled={cambiando}
          >
            {etiquetaConfirmar}
          </Button>
          <Button type="button" size="sm" variant="outline" onclick={cancelar} disabled={cambiando}>
            Cancelar
          </Button>
        </div>
      </div>
    {:else}
      <Button
        id={idAccion}
        type="button"
        variant={destino === 'bloqueado' ? 'outline' : 'default'}
        aria-label={ariaAccion}
        aria-describedby={bloqueoPropio ? idNotaBloqueo : undefined}
        onclick={abrirConfirmacion}
        disabled={bloqueoPropio || cambiando}
        aria-busy={cambiando}
      >
        {#if cambiando}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          {etiquetaAccion}…
        {:else if destino === 'bloqueado'}
          <Ban class="size-4" aria-hidden="true" />
          {etiquetaAccion}
        {:else}
          <RotateCcw class="size-4" aria-hidden="true" />
          {etiquetaAccion}
        {/if}
      </Button>
      {#if bloqueoPropio}
        <p id={idNotaBloqueo} class="text-right text-xs text-muted-foreground">
          No podés bloquear tu propia cuenta.
        </p>
      {/if}
    {/if}
  </div>
</article>
