<script lang="ts">
  import { LoaderCircle, Save } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { erroresDeZod, esquemaVehiculo } from '../esquemas.js';
  import type { DatosVehiculo, VehiculoConductor } from '../tipos.js';

  type Props = {
    vehiculo?: VehiculoConductor | null;
    guardando?: boolean;
    erroresCampo?: Record<string, string>;
    errorGeneral?: string;
    onGuardar: (datos: DatosVehiculo) => void;
    onCancelar: () => void;
  };

  let {
    vehiculo = null,
    guardando = false,
    erroresCampo: erroresServidor = {},
    errorGeneral = '',
    onGuardar,
    onCancelar
  }: Props = $props();

  let tipo = $state<'auto' | 'moto'>('auto');
  let patente = $state('');
  let marca = $state('');
  let modelo = $state('');
  let anio = $state('');
  let capacidadPasajeros = $state('1');
  let accesible = $state(false);
  let erroresValidacion = $state<Record<string, string>>({});

  $effect(() => {
    if (vehiculo) {
      tipo = vehiculo.tipo;
      patente = vehiculo.patente;
      marca = vehiculo.marca;
      modelo = vehiculo.modelo;
      anio = String(vehiculo.anio);
      capacidadPasajeros = String(vehiculo.capacidadPasajeros);
      accesible = vehiculo.accesible;
    }
  });

  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });

  function cambiarTipo(evento: Event): void {
    const valor = (evento.currentTarget as HTMLSelectElement).value;
    tipo = valor === 'moto' ? 'moto' : 'auto';
    if (tipo === 'moto') {
      capacidadPasajeros = '1';
      accesible = false;
    }
  }

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaVehiculo.safeParse({
      tipo,
      patente,
      marca,
      modelo,
      anio,
      capacidadPasajeros,
      accesible
    });

    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onGuardar(validacion.data);
  }
</script>

<form
  class="space-y-4 rounded-lg border bg-muted/20 p-4"
  onsubmit={enviar}
  novalidate
  aria-label={vehiculo ? 'Editar vehículo' : 'Nuevo vehículo'}
>
  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for="vehiculo-tipo">Tipo</Label>
      <Select id="vehiculo-tipo" bind:value={tipo} onchange={cambiarTipo} disabled={guardando}>
        <option value="auto">Auto</option>
        <option value="moto">Moto</option>
      </Select>
    </div>

    <div class="space-y-2">
      <Label for="vehiculo-patente">Patente</Label>
      <Input
        id="vehiculo-patente"
        placeholder="AB123CD"
        maxlength={12}
        bind:value={patente}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.patente)}
        aria-describedby={erroresCampo.patente ? 'error-vehiculo-patente' : undefined}
      />
      {#if erroresCampo.patente}
        <p id="error-vehiculo-patente" class="text-sm text-destructive">
          {erroresCampo.patente}
        </p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="vehiculo-marca">Marca</Label>
      <Input
        id="vehiculo-marca"
        placeholder="Toyota"
        maxlength={60}
        bind:value={marca}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.marca)}
        aria-describedby={erroresCampo.marca ? 'error-vehiculo-marca' : undefined}
      />
      {#if erroresCampo.marca}
        <p id="error-vehiculo-marca" class="text-sm text-destructive">{erroresCampo.marca}</p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="vehiculo-modelo">Modelo</Label>
      <Input
        id="vehiculo-modelo"
        placeholder="Corolla"
        maxlength={60}
        bind:value={modelo}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.modelo)}
        aria-describedby={erroresCampo.modelo ? 'error-vehiculo-modelo' : undefined}
      />
      {#if erroresCampo.modelo}
        <p id="error-vehiculo-modelo" class="text-sm text-destructive">{erroresCampo.modelo}</p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="vehiculo-anio">Año</Label>
      <Input
        id="vehiculo-anio"
        inputmode="numeric"
        placeholder="2020"
        bind:value={anio}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.anio)}
        aria-describedby={erroresCampo.anio ? 'error-vehiculo-anio' : undefined}
      />
      {#if erroresCampo.anio}
        <p id="error-vehiculo-anio" class="text-sm text-destructive">{erroresCampo.anio}</p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="vehiculo-capacidad">Capacidad de pasajeros</Label>
      <Select
        id="vehiculo-capacidad"
        bind:value={capacidadPasajeros}
        disabled={guardando || tipo === 'moto'}
      >
        {#each ['1', '2', '3', '4', '5', '6'] as cantidad (cantidad)}
          <option value={cantidad}>{cantidad}</option>
        {/each}
      </Select>
      {#if erroresCampo.capacidadPasajeros}
        <p class="text-sm text-destructive">{erroresCampo.capacidadPasajeros}</p>
      {/if}
      {#if tipo === 'moto'}
        <p class="text-xs text-muted-foreground">Una moto admite una sola plaza.</p>
      {/if}
    </div>
  </div>

  <label class="flex items-center gap-2 text-sm">
    <input
      type="checkbox"
      class="size-4 rounded border-input accent-primary"
      bind:checked={accesible}
      disabled={guardando || tipo === 'moto'}
    />
    Vehículo accesible
  </label>
  {#if erroresCampo.accesible}
    <p class="text-sm text-destructive">{erroresCampo.accesible}</p>
  {/if}

  {#if errorGeneral}
    <p
      role="alert"
      class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {errorGeneral}
    </p>
  {/if}

  <div class="flex flex-wrap items-center gap-2">
    <Button type="submit" disabled={guardando} aria-busy={guardando}>
      {#if guardando}
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Guardando…
      {:else}
        <Save class="size-4" aria-hidden="true" />
        {vehiculo ? 'Guardar cambios' : 'Registrar vehículo'}
      {/if}
    </Button>
    <Button type="button" variant="ghost" onclick={onCancelar} disabled={guardando}>
      Cancelar
    </Button>
  </div>
</form>
