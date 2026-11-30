<script lang="ts">
  import { MapPin } from '@lucide/svelte';
  import type { DireccionFrecuente } from '$lib/features/clientes/tipos.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { textoCoordenadas } from '$lib/mapa/coordenadas.js';

  /**
   * Un punto del recorrido. Ya no se cargan latitud y longitud a mano: el punto se elige en el
   * mapa o con una dirección guardada, y acá se muestra el resultado. Las coordenadas siguen
   * siendo el dato que viaja al servidor, pero escribirlas a mano no es algo que un pasajero
   * pueda hacer bien, y era la única forma de equivocarse sin que la pantalla lo note.
   */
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

  const texto = $derived(textoCoordenadas(latitud, longitud));
  const elegido = $derived(texto !== 'Sin definir');
  const errorCoordenadas = $derived(
    erroresCampo[`${id}.latitud`] ?? erroresCampo[`${id}.longitud`] ?? ''
  );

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

  <div
    class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm {elegido
      ? 'border-muted bg-muted/20'
      : 'border-dashed text-muted-foreground'}"
    aria-live="polite"
  >
    <MapPin class="size-4 shrink-0" aria-hidden="true" />
    {#if elegido}
      <span class="font-mono text-xs">{texto}</span>
      {#if direccion}
        <span class="text-muted-foreground">· {direccion}</span>
      {/if}
    {:else}
      <span>Tocá el mapa de abajo para fijar el {titulo.toLocaleLowerCase('es')}</span>
    {/if}
  </div>

  {#if errorCoordenadas}
    <p id={`error-${id}-punto`} class="text-sm text-destructive">{errorCoordenadas}</p>
  {/if}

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
  {/if}

  <div class="space-y-2">
    <Label for={`${id}-direccion`}>{titulo}: referencia (opcional)</Label>
    <Input
      id={`${id}-direccion`}
      placeholder="Av. de Mayo 1370, timbre 3"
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
