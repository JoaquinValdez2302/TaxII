<script lang="ts">
  import { LoaderCircle, Plus } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { LARGO_MAXIMO_ALIAS } from '../../constantes.js';
  import { erroresDeZod, esquemaNuevoMetodoPago } from '../../esquemas.js';
  import { OPCIONES_TOKEN_SIMULADO } from '../../estado.js';
  import type { DatosRegistrarMetodoPago } from '../../tipos.js';

  type Props = {
    guardando?: boolean;
    erroresCampo?: Record<string, string>;
    errorGeneral?: string;
    onGuardar: (datos: DatosRegistrarMetodoPago) => void;
    onCancelar: () => void;
  };

  let {
    guardando = false,
    erroresCampo: erroresServidor = {},
    errorGeneral = '',
    onGuardar,
    onCancelar
  }: Props = $props();

  let token = $state('');
  let alias = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaNuevoMetodoPago.safeParse({ token, alias });

    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onGuardar({ token: validacion.data.token, alias: validacion.data.alias });
  }
</script>

<form
  class="space-y-4 rounded-lg border bg-muted/20 p-4"
  onsubmit={enviar}
  novalidate
  aria-label="Agregar método de pago"
>
  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for="metodo-token">Tarjeta simulada</Label>
      <Select
        id="metodo-token"
        bind:value={token}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.token)}
        aria-describedby={erroresCampo.token ? 'error-metodo-token' : undefined}
      >
        <option value="">Elegí una tarjeta</option>
        {#each OPCIONES_TOKEN_SIMULADO as opcion (opcion.valor)}
          <option value={opcion.valor}>{opcion.etiqueta}</option>
        {/each}
      </Select>
      {#if erroresCampo.token}
        <p id="error-metodo-token" class="text-sm text-destructive">{erroresCampo.token}</p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for="metodo-alias">Alias (opcional)</Label>
      <Input
        id="metodo-alias"
        placeholder="Personal, Trabajo…"
        maxlength={LARGO_MAXIMO_ALIAS}
        bind:value={alias}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.alias)}
        aria-describedby={erroresCampo.alias ? 'error-metodo-alias' : undefined}
      />
      {#if erroresCampo.alias}
        <p id="error-metodo-alias" class="text-sm text-destructive">{erroresCampo.alias}</p>
      {/if}
    </div>
  </div>

  <p class="text-xs text-muted-foreground">
    Simulación: no se guardan datos reales. Elegí una tarjeta de prueba; no escribas números de
    tarjeta, códigos de seguridad ni vencimientos.
  </p>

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
        <Plus class="size-4" aria-hidden="true" />
        Agregar método
      {/if}
    </Button>
    <Button type="button" variant="ghost" onclick={onCancelar} disabled={guardando}>
      Cancelar
    </Button>
  </div>
</form>
