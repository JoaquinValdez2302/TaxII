<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { OPCIONES_HABILITACION } from '$lib/features/admin/estado.js';
  import type { EstadoHabilitacionFiltro } from '$lib/features/admin/tipos.js';

  type Props = {
    estadoHabilitacion?: EstadoHabilitacionFiltro;
    conductorUsuarioId?: string;
    errorConductor?: string;
    onLimpiar: () => void;
  };

  let {
    estadoHabilitacion = $bindable<EstadoHabilitacionFiltro>('pendiente'),
    conductorUsuarioId = $bindable(''),
    errorConductor = '',
    onLimpiar
  }: Props = $props();
</script>

<div class="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
  <div class="grid gap-3 sm:grid-cols-2">
    <div>
      <Label for="filtro-habilitacion-vehiculos">Estado de habilitación del vehículo</Label>
      <Select id="filtro-habilitacion-vehiculos" bind:value={estadoHabilitacion} class="mt-1">
        {#each OPCIONES_HABILITACION as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div>
      <Label for="filtro-conductor-vehiculos">Usuario conductor (UUID, opcional)</Label>
      <Input
        id="filtro-conductor-vehiculos"
        bind:value={conductorUsuarioId}
        class="mt-1 font-mono"
        placeholder="00000000-0000-4000-8000-000000000000"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorConductor)}
        aria-describedby={errorConductor ? 'error-conductor-vehiculos' : undefined}
      />
      {#if errorConductor}
        <p id="error-conductor-vehiculos" class="mt-1 text-sm text-destructive">{errorConductor}</p>
      {/if}
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-muted-foreground">
      El filtro por conductor se aplica cuando el UUID está completo; mientras tanto se ignora y no
      se consulta el backend.
    </p>
    <Button variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
  </div>
</div>
