<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import {
    ETIQUETAS_FILTRO_VIAJES,
    OPCIONES_ESTADO_VIAJES
  } from '$lib/features/operador/estado.js';
  import type { EstadoFiltroViaje } from '$lib/features/operador/tipos.js';

  type Props = {
    estado?: EstadoFiltroViaje;
    conductorUsuarioId?: string;
    clienteUsuarioId?: string;
    errorConductor?: string;
    errorCliente?: string;
    onLimpiar: () => void;
  };

  let {
    estado = $bindable('activo'),
    conductorUsuarioId = $bindable(''),
    clienteUsuarioId = $bindable(''),
    errorConductor = '',
    errorCliente = '',
    onLimpiar
  }: Props = $props();

  const cantidadAvanzados = $derived(
    Number(conductorUsuarioId.trim().length > 0) + Number(clienteUsuarioId.trim().length > 0)
  );
</script>

<div class="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
  <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div class="w-full sm:w-56">
      <Label for="filtro-estado-viajes">Estado del viaje</Label>
      <Select id="filtro-estado-viajes" bind:value={estado} class="mt-1">
        {#each OPCIONES_ESTADO_VIAJES as opcion (opcion)}
          <option value={opcion}>{ETIQUETAS_FILTRO_VIAJES[opcion]}</option>
        {/each}
      </Select>
    </div>
    <p class="text-sm text-muted-foreground sm:pb-2">
      «Activos» agrupa los viajes asignados, arribados y en curso.
    </p>
  </div>

  <details class="rounded-lg border bg-muted/20 px-3 py-2">
    <summary
      class="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <span>Filtros avanzados</span>
      {#if cantidadAvanzados > 0}
        <span class="ml-1 text-muted-foreground">({cantidadAvanzados})</span>
      {/if}
    </summary>

    <div class="mt-3 grid gap-3 sm:grid-cols-2">
      <div>
        <Label for="filtro-conductor-viajes">Usuario conductor (UUID)</Label>
        <Input
          id="filtro-conductor-viajes"
          bind:value={conductorUsuarioId}
          class="mt-1 font-mono"
          placeholder="00000000-0000-4000-8000-000000000000"
          autocomplete="off"
          spellcheck="false"
          aria-invalid={Boolean(errorConductor)}
          aria-describedby={errorConductor ? 'error-conductor-viajes' : undefined}
        />
        {#if errorConductor}
          <p id="error-conductor-viajes" class="mt-1 text-sm text-destructive">{errorConductor}</p>
        {/if}
      </div>

      <div>
        <Label for="filtro-cliente-viajes">Usuario cliente (UUID)</Label>
        <Input
          id="filtro-cliente-viajes"
          bind:value={clienteUsuarioId}
          class="mt-1 font-mono"
          placeholder="00000000-0000-4000-8000-000000000000"
          autocomplete="off"
          spellcheck="false"
          aria-invalid={Boolean(errorCliente)}
          aria-describedby={errorCliente ? 'error-cliente-viajes' : undefined}
        />
        {#if errorCliente}
          <p id="error-cliente-viajes" class="mt-1 text-sm text-destructive">{errorCliente}</p>
        {/if}
      </div>
    </div>

    <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-muted-foreground">
        El filtro se aplica cuando el UUID está completo; mientras tanto se ignora.
      </p>
      <Button variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
    </div>
  </details>
</div>
