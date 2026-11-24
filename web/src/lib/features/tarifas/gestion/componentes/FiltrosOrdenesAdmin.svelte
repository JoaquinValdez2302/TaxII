<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { OPCIONES_ESTADO_ORDEN_FILTRO, OPCIONES_TIPO_ORDEN_FILTRO } from '../estado.js';
  import type { EstadoOrdenFiltro, TipoOrdenFiltro } from '../tipos.js';

  type Props = {
    estado?: EstadoOrdenFiltro;
    tipo?: TipoOrdenFiltro;
    usuarioId?: string;
    viajeId?: string;
    desde?: string;
    hasta?: string;
    errorUsuario?: string;
    errorViaje?: string;
    errorDesde?: string;
    errorHasta?: string;
    onLimpiar: () => void;
  };

  let {
    estado = $bindable<EstadoOrdenFiltro>('todos'),
    tipo = $bindable<TipoOrdenFiltro>('todos'),
    usuarioId = $bindable(''),
    viajeId = $bindable(''),
    desde = $bindable(''),
    hasta = $bindable(''),
    errorUsuario,
    errorViaje,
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
  aria-label="Filtros del historial de órdenes"
  onsubmit={evitarEnvio}
>
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div>
      <Label for="filtro-orden-estado">Estado de la orden</Label>
      <Select id="filtro-orden-estado" bind:value={estado} class="mt-1">
        {#each OPCIONES_ESTADO_ORDEN_FILTRO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div>
      <Label for="filtro-orden-tipo">Tipo de orden</Label>
      <Select id="filtro-orden-tipo" bind:value={tipo} class="mt-1">
        {#each OPCIONES_TIPO_ORDEN_FILTRO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div class="lg:col-span-2">
      <Label for="filtro-orden-pagador">Pagador (UUID, opcional)</Label>
      <Input
        id="filtro-orden-pagador"
        bind:value={usuarioId}
        class="mt-1"
        maxlength={36}
        placeholder="00000000-0000-4000-8000-000000000000"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorUsuario)}
        aria-describedby={errorUsuario ? 'filtro-orden-pagador-error' : undefined}
      />
      {#if errorUsuario}
        <p id="filtro-orden-pagador-error" class="mt-1 text-sm text-destructive">{errorUsuario}</p>
      {/if}
    </div>

    <div class="lg:col-span-2">
      <Label for="filtro-orden-viaje">Viaje (UUID, opcional)</Label>
      <Input
        id="filtro-orden-viaje"
        bind:value={viajeId}
        class="mt-1"
        maxlength={36}
        placeholder="00000000-0000-4000-8000-000000000000"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorViaje)}
        aria-describedby={errorViaje ? 'filtro-orden-viaje-error' : undefined}
      />
      {#if errorViaje}
        <p id="filtro-orden-viaje-error" class="mt-1 text-sm text-destructive">{errorViaje}</p>
      {/if}
    </div>

    <div>
      <Label for="filtro-orden-desde">Desde (AAAA-MM-DD)</Label>
      <Input
        id="filtro-orden-desde"
        bind:value={desde}
        class="mt-1"
        maxlength={10}
        inputmode="numeric"
        placeholder="2026-11-01"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorDesde)}
        aria-describedby={errorDesde ? 'filtro-orden-desde-error' : 'filtro-orden-dias-ayuda'}
      />
      {#if errorDesde}
        <p id="filtro-orden-desde-error" class="mt-1 text-sm text-destructive">{errorDesde}</p>
      {/if}
    </div>

    <div>
      <Label for="filtro-orden-hasta">Hasta (AAAA-MM-DD)</Label>
      <Input
        id="filtro-orden-hasta"
        bind:value={hasta}
        class="mt-1"
        maxlength={10}
        inputmode="numeric"
        placeholder="2026-11-30"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={Boolean(errorHasta)}
        aria-describedby={errorHasta ? 'filtro-orden-hasta-error' : 'filtro-orden-dias-ayuda'}
      />
      {#if errorHasta}
        <p id="filtro-orden-hasta-error" class="mt-1 text-sm text-destructive">{errorHasta}</p>
      {/if}
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <p id="filtro-orden-dias-ayuda" class="text-xs text-muted-foreground">
      Los filtros se aplican al cambiar cada campo; «Todos» no envía el filtro. Los días son
      inclusivos y se interpretan en UTC.
    </p>
    <Button type="button" variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
  </div>
</form>
