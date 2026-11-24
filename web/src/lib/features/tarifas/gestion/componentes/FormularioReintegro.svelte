<script lang="ts">
  import { LoaderCircle, ShieldAlert } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import {
    codigoDeError,
    detalleDeError,
    erroresCampoDe,
    esConflictoDeReintegro,
    mensajeDeError
  } from '../errores.js';
  import { erroresDeZod, esquemaReintegro } from '../esquemas.js';
  import { formatearImporte } from '../formato.js';
  import { saldoReintegrable } from '../estado.js';
  import type { OrdenCobro, ReintegroEntrada } from '../tipos.js';

  type Props = {
    orden: OrdenCobro;
    enviando: boolean;
    error: unknown;
    onEnviar: (datos: ReintegroEntrada) => void;
    onCancelar: () => void;
  };

  let { orden, enviando, error, onEnviar, onCancelar }: Props = $props();

  const ID_IMPORTE = $derived(`reintegro-importe-${orden.id}`);
  const ID_MOTIVO = $derived(`reintegro-motivo-${orden.id}`);
  const ID_AYUDA_MOTIVO = $derived(`reintegro-motivo-ayuda-${orden.id}`);
  const ID_ERROR_MOTIVO = $derived(`reintegro-motivo-error-${orden.id}`);
  const ID_AYUDA_IMPORTE = $derived(`reintegro-importe-ayuda-${orden.id}`);
  const ID_ERROR_IMPORTE = $derived(`reintegro-importe-error-${orden.id}`);

  let importe = $state('');
  let motivo = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const saldo = $derived(saldoReintegrable(orden.importe, orden.reintegrado));
  const erroresServidor = $derived(error ? erroresCampoDe(error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const conflicto = $derived(esConflictoDeReintegro(error));
  const codigo = $derived(codigoDeError(error));
  const detalle = $derived(detalleDeError(error));
  const errorGeneral = $derived(
    error && !conflicto && Object.keys(erroresServidor).length === 0 ? mensajeDeError(error) : ''
  );
  const descripcionMotivo = $derived(
    erroresCampo.motivo ? `${ID_AYUDA_MOTIVO} ${ID_ERROR_MOTIVO}` : ID_AYUDA_MOTIVO
  );

  // El formulario aparece dentro de la tarjeta: llevar el foco permite seguir
  // con el teclado sin recorrer de nuevo toda la página.
  $effect(() => {
    document.getElementById(ID_IMPORTE)?.focus();
  });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaReintegro.safeParse({ importe, motivo });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onEnviar(validacion.data);
  }
</script>

<form
  class="space-y-3 rounded-lg border bg-muted/20 p-3"
  aria-label="Registrar reintegro"
  onsubmit={enviar}
  novalidate
>
  <div class="grid gap-3 sm:grid-cols-2">
    <div>
      <Label for={ID_IMPORTE}>Importe a reintegrar</Label>
      <Input
        id={ID_IMPORTE}
        bind:value={importe}
        class="mt-1"
        inputmode="decimal"
        placeholder="10.00"
        autocomplete="off"
        spellcheck="false"
        disabled={enviando}
        aria-invalid={Boolean(erroresCampo.importe)}
        aria-describedby={erroresCampo.importe ? ID_ERROR_IMPORTE : ID_AYUDA_IMPORTE}
      />
      <p id={ID_AYUDA_IMPORTE} class="mt-1 text-xs text-muted-foreground">
        Saldo reintegrable: {formatearImporte(saldo, orden.moneda)}. El importe no puede superarlo.
      </p>
      {#if erroresCampo.importe}
        <p id={ID_ERROR_IMPORTE} class="mt-1 text-sm text-destructive">
          {erroresCampo.importe}
        </p>
      {/if}
    </div>

    <div>
      <Label for={ID_MOTIVO}>Motivo del reintegro</Label>
      <Textarea
        id={ID_MOTIVO}
        bind:value={motivo}
        class="mt-1"
        placeholder="Detallá por qué se devuelve el importe."
        maxlength={300}
        disabled={enviando}
        aria-invalid={Boolean(erroresCampo.motivo)}
        aria-describedby={descripcionMotivo}
      />
      <p id={ID_AYUDA_MOTIVO} class="mt-1 text-xs text-muted-foreground">
        Entre 5 y 300 caracteres. {motivo.trim().length}/300 escritos.
      </p>
      {#if erroresCampo.motivo}
        <p id={ID_ERROR_MOTIVO} class="mt-1 text-sm text-destructive">{erroresCampo.motivo}</p>
      {/if}
    </div>
  </div>

  {#if conflicto}
    <div
      role="alert"
      class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
    >
      <p class="flex items-center gap-2 font-medium">
        <ShieldAlert class="size-4" aria-hidden="true" />
        No se pudo registrar el reintegro
      </p>
      <p class="mt-1">{mensajeDeError(error)}</p>
      {#if codigo}
        <p class="mt-1 font-mono text-xs">{codigo}</p>
      {/if}
      {#if detalle}
        <p class="mt-1 text-xs text-amber-900/80">{detalle}</p>
      {/if}
    </div>
  {:else if errorGeneral}
    <p
      role="alert"
      class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {errorGeneral}
      {#if detalle}
        <span class="mt-1 block text-xs text-destructive/80">{detalle}</span>
      {/if}
    </p>
  {/if}

  <div class="flex flex-wrap items-center gap-2">
    <Button type="submit" size="sm" disabled={enviando} aria-busy={enviando}>
      {#if enviando}
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Registrando…
      {:else}
        Registrar reintegro
      {/if}
    </Button>
    <Button type="button" size="sm" variant="outline" onclick={onCancelar} disabled={enviando}>
      Cancelar
    </Button>
  </div>
</form>
