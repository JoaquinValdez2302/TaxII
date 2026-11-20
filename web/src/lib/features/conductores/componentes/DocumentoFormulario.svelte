<script lang="ts">
  import { LoaderCircle, Save } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { erroresDeZod, esquemaDocumentoConductor } from '../esquemas.js';
  import { etiquetaVigencia } from '../estado.js';
  import type { DatosDocumentoConductor, DocumentoConductor } from '../tipos.js';

  type Props = {
    id: string;
    titulo: string;
    descripcion?: string;
    documento?: DocumentoConductor | null;
    guardando?: boolean;
    erroresCampo?: Record<string, string>;
    errorGeneral?: string;
    onGuardar: (datos: DatosDocumentoConductor) => void;
  };

  let {
    id,
    titulo,
    descripcion,
    documento = null,
    guardando = false,
    erroresCampo: erroresServidor = {},
    errorGeneral = '',
    onGuardar
  }: Props = $props();

  let referencia = $state('');
  let venceEn = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  $effect(() => {
    referencia = documento?.referencia ?? '';
    venceEn = documento?.venceEn ?? '';
  });

  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const vigencia = $derived(documento ? etiquetaVigencia(documento.venceEn) : null);

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaDocumentoConductor.safeParse({ referencia, venceEn });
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
  aria-label={descripcion ? `${titulo} · ${descripcion}` : titulo}
>
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div>
      <h3 class="text-sm font-semibold">{titulo}</h3>
      {#if descripcion}
        <p class="text-xs text-muted-foreground">{descripcion}</p>
      {/if}
    </div>
    {#if vigencia}
      <span
        class={vigencia === 'Vigente'
          ? 'rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800'
          : 'rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive'}
      >
        {vigencia}
      </span>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="space-y-2">
      <Label for={`documento-${id}-referencia`}>Referencia</Label>
      <Input
        id={`documento-${id}-referencia`}
        placeholder="Número o identificación del documento"
        maxlength={120}
        bind:value={referencia}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.referencia)}
        aria-describedby={erroresCampo.referencia ? `error-documento-${id}-referencia` : undefined}
      />
      {#if erroresCampo.referencia}
        <p id={`error-documento-${id}-referencia`} class="text-sm text-destructive">
          {erroresCampo.referencia}
        </p>
      {/if}
    </div>

    <div class="space-y-2">
      <Label for={`documento-${id}-venceEn`}>Vence el</Label>
      <Input
        id={`documento-${id}-venceEn`}
        type="date"
        bind:value={venceEn}
        disabled={guardando}
        aria-invalid={Boolean(erroresCampo.venceEn)}
        aria-describedby={erroresCampo.venceEn ? `error-documento-${id}-venceEn` : undefined}
      />
      {#if erroresCampo.venceEn}
        <p id={`error-documento-${id}-venceEn`} class="text-sm text-destructive">
          {erroresCampo.venceEn}
        </p>
      {/if}
    </div>
  </div>

  {#if errorGeneral}
    <p
      role="alert"
      class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {errorGeneral}
    </p>
  {/if}

  <Button type="submit" variant="outline" disabled={guardando} aria-busy={guardando}>
    {#if guardando}
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      Guardando…
    {:else}
      <Save class="size-4" aria-hidden="true" />
      Guardar documento
    {/if}
  </Button>
</form>
