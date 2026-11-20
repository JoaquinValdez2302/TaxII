<script lang="ts">
  import { LoaderCircle, Save } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { ETIQUETAS_TIPO_DIRECCION, TIPOS_DIRECCION } from '../constantes.js';
  import { erroresDeZod, esquemaDireccion } from '../esquemas.js';
  import type { DatosDireccionCrear, DireccionFrecuente } from '../tipos.js';

  type Props = {
    direccion?: DireccionFrecuente | null;
    guardando?: boolean;
    erroresCampo?: Record<string, string>;
    errorGeneral?: string;
    onGuardar: (datos: DatosDireccionCrear) => void;
    onCancelar: () => void;
  };

  let {
    direccion = null,
    guardando = false,
    erroresCampo: erroresServidor = {},
    errorGeneral = '',
    onGuardar,
    onCancelar
  }: Props = $props();

  let etiqueta = $state('');
  let calle = $state('');
  let tipo = $state<'origen' | 'destino' | 'ambos'>('ambos');
  let latitud = $state('');
  let longitud = $state('');
  let favorita = $state(false);
  let erroresValidacion = $state<Record<string, string>>({});

  $effect(() => {
    etiqueta = direccion?.etiqueta ?? '';
    calle = direccion?.direccion ?? '';
    tipo = direccion?.tipo ?? 'ambos';
    latitud = direccion?.latitud?.toString() ?? '';
    longitud = direccion?.longitud?.toString() ?? '';
    favorita = direccion?.favorita ?? false;
  });

  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaDireccion.safeParse({
      etiqueta,
      direccion: calle,
      tipo,
      latitud,
      longitud,
      favorita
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
  aria-label={direccion ? 'Editar dirección frecuente' : 'Nueva dirección frecuente'}
>
  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for="direccion-etiqueta">Etiqueta</Label>
      <Input
        id="direccion-etiqueta"
        placeholder="Casa, Trabajo…"
        maxlength={50}
        bind:value={etiqueta}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.etiqueta)}
        aria-describedby={erroresCampo.etiqueta ? 'error-direccion-etiqueta' : undefined}
      />
      {#if erroresCampo.etiqueta}
        <p id="error-direccion-etiqueta" class="text-sm text-destructive">
          {erroresCampo.etiqueta}
        </p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="direccion-tipo">Tipo</Label>
      <Select id="direccion-tipo" bind:value={tipo} disabled={guardando}>
        {#each TIPOS_DIRECCION as opcion (opcion)}
          <option value={opcion}>{ETIQUETAS_TIPO_DIRECCION[opcion]}</option>
        {/each}
      </Select>
    </div>
  </div>

  <div class="space-y-2">
    <Label for="direccion-calle">Dirección</Label>
    <Input
      id="direccion-calle"
      placeholder="Av. Siempre Viva 742"
      maxlength={200}
      bind:value={calle}
      disabled={guardando}
      aria-invalid={Boolean(erroresCampo.direccion)}
      aria-describedby={erroresCampo.direccion ? 'error-direccion-calle' : undefined}
    />
    {#if erroresCampo.direccion}
      <p id="error-direccion-calle" class="text-sm text-destructive">{erroresCampo.direccion}</p>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for="direccion-latitud">Latitud (opcional)</Label>
      <Input
        id="direccion-latitud"
        type="text"
        inputmode="decimal"
        placeholder="-34.6037"
        bind:value={latitud}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.latitud)}
        aria-describedby={erroresCampo.latitud ? 'error-direccion-latitud' : undefined}
      />
      {#if erroresCampo.latitud}
        <p id="error-direccion-latitud" class="text-sm text-destructive">
          {erroresCampo.latitud}
        </p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="direccion-longitud">Longitud (opcional)</Label>
      <Input
        id="direccion-longitud"
        type="text"
        inputmode="decimal"
        placeholder="-58.3816"
        bind:value={longitud}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.longitud)}
        aria-describedby={erroresCampo.longitud ? 'error-direccion-longitud' : undefined}
      />
      {#if erroresCampo.longitud}
        <p id="error-direccion-longitud" class="text-sm text-destructive">
          {erroresCampo.longitud}
        </p>
      {/if}
    </div>
  </div>

  <label class="flex items-center gap-2 text-sm">
    <input
      type="checkbox"
      class="size-4 rounded border-input accent-primary"
      bind:checked={favorita}
      disabled={guardando}
    />
    Marcar como favorita
  </label>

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
        {direccion ? 'Guardar cambios' : 'Agregar dirección'}
      {/if}
    </Button>
    <Button type="button" variant="ghost" onclick={onCancelar} disabled={guardando}>
      Cancelar
    </Button>
  </div>
</form>
