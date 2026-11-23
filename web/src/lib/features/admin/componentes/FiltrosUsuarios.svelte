<script lang="ts">
  import { Search } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import {
    OPCIONES_ESTADO_CUENTA_FILTRO,
    OPCIONES_ROL_FILTRO
  } from '$lib/features/admin/estado.js';
  import type { EstadoCuentaFiltro, RolUsuarioFiltro } from '$lib/features/admin/tipos.js';

  type Props = {
    rol?: RolUsuarioFiltro;
    estado?: EstadoCuentaFiltro;
    buscar?: string;
    onBuscar: () => void;
    onLimpiar: () => void;
  };

  let {
    rol = $bindable<RolUsuarioFiltro>('todos'),
    estado = $bindable<EstadoCuentaFiltro>('todos'),
    buscar = $bindable(''),
    onBuscar,
    onLimpiar
  }: Props = $props();

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    onBuscar();
  }
</script>

<form
  class="space-y-3 rounded-xl border bg-card p-4 shadow-sm"
  aria-label="Filtros de cuentas"
  onsubmit={enviar}
>
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div>
      <Label for="filtro-rol-cuentas">Rol</Label>
      <Select id="filtro-rol-cuentas" bind:value={rol} class="mt-1">
        {#each OPCIONES_ROL_FILTRO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div>
      <Label for="filtro-estado-cuentas">Estado de la cuenta</Label>
      <Select id="filtro-estado-cuentas" bind:value={estado} class="mt-1">
        {#each OPCIONES_ESTADO_CUENTA_FILTRO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
    </div>

    <div class="sm:col-span-2">
      <Label for="filtro-buscar-cuentas">Buscar por nombre o email</Label>
      <div class="mt-1 flex gap-2">
        <Input
          id="filtro-buscar-cuentas"
          bind:value={buscar}
          maxlength={100}
          placeholder="Ej.: ana o ana@taxii.test"
          autocomplete="off"
          spellcheck="false"
        />
        <Button type="submit" variant="secondary">
          <Search class="size-4" aria-hidden="true" />
          Buscar
        </Button>
      </div>
      <p class="mt-1 text-xs text-muted-foreground">
        La búsqueda es literal y se aplica al presionar «Buscar» o Enter; no se consulta en cada
        tecla.
      </p>
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-muted-foreground">
      «Todos» no envía el filtro. El listado va de la cuenta más reciente a la más antigua.
    </p>
    <Button type="button" variant="outline" size="sm" onclick={onLimpiar}>Limpiar filtros</Button>
  </div>
</form>
