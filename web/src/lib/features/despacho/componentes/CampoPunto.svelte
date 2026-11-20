<script lang="ts">
  import type { DireccionFrecuente } from '$lib/features/clientes/tipos.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';

  type Props = {
    titulo: string;
    id: string;
    latitud?: string;
    longitud?: string;
    direccion?: string;
    direcciones: DireccionFrecuente[];
    erroresCampo?: Record<string, string>;
  };

  let {
    titulo,
    id,
    latitud = $bindable(''),
    longitud = $bindable(''),
    direccion = $bindable(''),
    direcciones,
    erroresCampo = {}
  }: Props = $props();

  let seleccion = $state('');

  function aplicarDireccion(evento: Event): void {
    const valor = (evento.currentTarget as HTMLSelectElement).value;
    const elegida = direcciones.find((item) => item.id === valor);
    if (elegida && elegida.latitud !== null && elegida.longitud !== null) {
      latitud = String(elegida.latitud);
      longitud = String(elegida.longitud);
      direccion = elegida.direccion;
    }
    seleccion = '';
  }
</script>

<fieldset class="space-y-4 rounded-lg border p-4">
  <legend class="px-1 text-sm font-semibold">{titulo}</legend>

  {#if direcciones.length > 0}
    <div class="space-y-2">
      <Label for={`${id}-guardada`}>Usar dirección guardada para {titulo}</Label>
      <Select id={`${id}-guardada`} bind:value={seleccion} onchange={aplicarDireccion}>
        <option value="">Elegir una dirección guardada…</option>
        {#each direcciones as item (item.id)}
          <option value={item.id}>{item.etiqueta} · {item.direccion}</option>
        {/each}
      </Select>
    </div>
  {:else}
    <p class="text-xs text-muted-foreground">
      No tenés direcciones guardadas con coordenadas. Ingresá latitud y longitud manualmente.
    </p>
  {/if}

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for={`${id}-latitud`}>{titulo}: latitud</Label>
      <Input
        id={`${id}-latitud`}
        inputmode="decimal"
        placeholder="-34.6037"
        bind:value={latitud}
        aria-invalid={Boolean(erroresCampo[`${id}.latitud`])}
        aria-describedby={erroresCampo[`${id}.latitud`] ? `error-${id}-latitud` : undefined}
      />
      {#if erroresCampo[`${id}.latitud`]}
        <p id={`error-${id}-latitud`} class="text-sm text-destructive">
          {erroresCampo[`${id}.latitud`]}
        </p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for={`${id}-longitud`}>{titulo}: longitud</Label>
      <Input
        id={`${id}-longitud`}
        inputmode="decimal"
        placeholder="-58.3816"
        bind:value={longitud}
        aria-invalid={Boolean(erroresCampo[`${id}.longitud`])}
        aria-describedby={erroresCampo[`${id}.longitud`] ? `error-${id}-longitud` : undefined}
      />
      {#if erroresCampo[`${id}.longitud`]}
        <p id={`error-${id}-longitud`} class="text-sm text-destructive">
          {erroresCampo[`${id}.longitud`]}
        </p>
      {/if}
    </div>
  </div>

  <div class="space-y-2">
    <Label for={`${id}-direccion`}>{titulo}: dirección (opcional)</Label>
    <Input
      id={`${id}-direccion`}
      placeholder="Av. de Mayo 1370"
      maxlength={200}
      bind:value={direccion}
      aria-invalid={Boolean(erroresCampo[`${id}.direccion`])}
      aria-describedby={erroresCampo[`${id}.direccion`] ? `error-${id}-direccion` : undefined}
    />
    {#if erroresCampo[`${id}.direccion`]}
      <p id={`error-${id}-direccion`} class="text-sm text-destructive">
        {erroresCampo[`${id}.direccion`]}
      </p>
    {/if}
  </div>
</fieldset>
