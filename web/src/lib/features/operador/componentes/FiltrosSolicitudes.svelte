<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import {
    ETIQUETAS_FILTRO_SOLICITUDES,
    OPCIONES_ESTADO_SOLICITUDES
  } from '$lib/features/operador/estado.js';
  import type { EstadoFiltroSolicitud } from '$lib/features/operador/tipos.js';

  type Props = {
    estado?: EstadoFiltroSolicitud;
    clienteUsuarioId?: string;
    errorCliente?: string;
    onLimpiar: () => void;
  };

  let {
    estado = $bindable('buscando'),
    clienteUsuarioId = $bindable(''),
    errorCliente = '',
    onLimpiar
  }: Props = $props();
</script>

<div class="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div>
      <Label for="filtro-estado-solicitudes">Estado de la solicitud</Label>
      <Select id="filtro-estado-solicitudes" bind:value={estado} class="mt-1">
        {#each OPCIONES_ESTADO_SOLICITUDES as opcion (opcion)}
          <option value={opcion}>{ETIQUETAS_FILTRO_SOLICITUDES[opcion]}</option>
        {/each}
      </Select>
    </div>

    <div class="sm:col-span-1 lg:col-span-2">
      <Label for="filtro-cliente-solicitudes">Usuario cliente (UUID, opcional)</Label>
      <Input
        id="filtro-cliente-solicitudes"
        bind:value={clienteUsuarioId}
        class="mt-1 font-mono"
        placeholder="00000000-0000-4000-8000-000000000000"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorCliente)}
        aria-describedby={errorCliente ? 'error-cliente-solicitudes' : undefined}
      />
      {#if errorCliente}
        <p id="error-cliente-solicitudes" class="mt-1 text-sm text-destructive">{errorCliente}</p>
      {/if}
    </div>

    <div class="flex items-end">
      <Button variant="outline" class="w-full sm:w-auto" onclick={onLimpiar}>
        Limpiar filtros
      </Button>
    </div>
  </div>

  <p class="text-xs text-muted-foreground">
    «Activas» agrupa las solicitudes en búsqueda y las ya asignadas. El filtro por cliente se aplica
    cuando el UUID está completo.
  </p>
</div>
