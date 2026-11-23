<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { OPCIONES_HABILITACION, OPCIONES_OPERATIVO } from '$lib/features/admin/estado.js';
  import type {
    EstadoHabilitacionFiltro,
    EstadoOperativoFiltro
  } from '$lib/features/admin/tipos.js';

  type Props = {
    estadoHabilitacion?: EstadoHabilitacionFiltro;
    estadoOperativo?: EstadoOperativoFiltro;
    onLimpiar: () => void;
  };

  let {
    estadoHabilitacion = $bindable<EstadoHabilitacionFiltro>('pendiente'),
    estadoOperativo = $bindable<EstadoOperativoFiltro>('todos'),
    onLimpiar
  }: Props = $props();
</script>

<div class="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
  <div class="grid gap-3 sm:grid-cols-2">
    <div>
      <Label for="filtro-habilitacion-conductores">Estado de habilitación del conductor</Label>
      <Select id="filtro-habilitacion-conductores" bind:value={estadoHabilitacion} class="mt-1">
        {#each OPCIONES_HABILITACION as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div>
      <Label for="filtro-operativo-conductores">Estado operativo del conductor</Label>
      <Select id="filtro-operativo-conductores" bind:value={estadoOperativo} class="mt-1">
        {#each OPCIONES_OPERATIVO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-muted-foreground">
      La cola arranca en «Pendiente» para mostrar primero lo que espera una decisión. «Todas» no
      envía el filtro de habilitación.
    </p>
    <Button variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
  </div>
</div>
