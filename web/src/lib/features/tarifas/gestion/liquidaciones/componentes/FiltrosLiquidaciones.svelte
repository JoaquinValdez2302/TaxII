<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { OPCIONES_ESTADO_LIQUIDACION_FILTRO } from '../estado.js';
  import type { EstadoLiquidacionFiltro } from '../tipos.js';

  type Props = {
    conductorUsuarioId?: string;
    estado?: EstadoLiquidacionFiltro;
    desde?: string;
    hasta?: string;
    errorConductor?: string;
    errorDesde?: string;
    errorHasta?: string;
    onLimpiar: () => void;
  };

  let {
    conductorUsuarioId = $bindable(''),
    estado = $bindable<EstadoLiquidacionFiltro>('todos'),
    desde = $bindable(''),
    hasta = $bindable(''),
    errorConductor,
    errorDesde,
    errorHasta,
    onLimpiar
  }: Props = $props();

  function evitarEnvio(evento: SubmitEvent): void {
    evento.preventDefault();
  }
</script>

<form
  class="space-y-3 rounded-xl border bg-card p-4 shadow-sm"
  aria-label="Filtros del historial de liquidaciones"
  onsubmit={evitarEnvio}
>
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div class="lg:col-span-2">
      <Label for="filtro-liquidacion-conductor">Conductor (UUID, opcional)</Label>
      <Input
        id="filtro-liquidacion-conductor"
        bind:value={conductorUsuarioId}
        class="mt-1"
        maxlength={36}
        placeholder="00000000-0000-4000-8000-000000000000"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorConductor)}
        aria-describedby={errorConductor ? 'filtro-liquidacion-conductor-error' : undefined}
      />
      {#if errorConductor}
        <p id="filtro-liquidacion-conductor-error" class="mt-1 text-sm text-destructive">
          {errorConductor}
        </p>
      {/if}
    </div>

    <div class="lg:col-span-2">
      <Label for="filtro-liquidacion-estado">Estado de la liquidación</Label>
      <Select id="filtro-liquidacion-estado" bind:value={estado} class="mt-1">
        {#each OPCIONES_ESTADO_LIQUIDACION_FILTRO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div>
      <Label for="filtro-liquidacion-desde">Desde de la creación (AAAA-MM-DD)</Label>
      <Input
        id="filtro-liquidacion-desde"
        bind:value={desde}
        class="mt-1"
        maxlength={10}
        inputmode="numeric"
        placeholder="2026-11-01"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorDesde)}
        aria-describedby={errorDesde
          ? 'filtro-liquidacion-desde-error'
          : 'filtro-liquidacion-dias-ayuda'}
      />
      {#if errorDesde}
        <p id="filtro-liquidacion-desde-error" class="mt-1 text-sm text-destructive">
          {errorDesde}
        </p>
      {/if}
    </div>

    <div>
      <Label for="filtro-liquidacion-hasta">Hasta de la creación (AAAA-MM-DD)</Label>
      <Input
        id="filtro-liquidacion-hasta"
        bind:value={hasta}
        class="mt-1"
        maxlength={10}
        inputmode="numeric"
        placeholder="2026-11-30"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorHasta)}
        aria-describedby={errorHasta
          ? 'filtro-liquidacion-hasta-error'
          : 'filtro-liquidacion-dias-ayuda'}
      />
      {#if errorHasta}
        <p id="filtro-liquidacion-hasta-error" class="mt-1 text-sm text-destructive">
          {errorHasta}
        </p>
      {/if}
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <p id="filtro-liquidacion-dias-ayuda" class="text-xs text-muted-foreground">
      Los filtros se aplican al cambiar cada campo; «Todas» no envía el estado. Los días filtran la
      fecha de creación de la liquidación, inclusivos y en UTC.
    </p>
    <Button type="button" variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
  </div>
</form>
