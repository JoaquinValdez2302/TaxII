<script lang="ts">
  import { Check, CreditCard, LoaderCircle, Pencil, Star, Trash, X } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { LARGO_MAXIMO_ALIAS } from '../../constantes.js';
  import { esquemaAlias } from '../../esquemas.js';
  import { etiquetaMarca } from '../../estado.js';
  import { formatearFecha } from '../../formato.js';
  import type { MetodoPago } from '../../tipos.js';

  type Props = {
    metodo: MetodoPago;
    ocupado?: boolean;
    guardandoAlias?: boolean;
    eliminando?: boolean;
    onPredeterminar: () => void;
    onGuardarAlias: (alias: string) => void;
    onEliminar: () => void;
  };

  let {
    metodo,
    ocupado = false,
    guardandoAlias = false,
    eliminando = false,
    onPredeterminar,
    onGuardarAlias,
    onEliminar
  }: Props = $props();

  let editandoAlias = $state(false);
  let alias = $state('');
  let errorAlias = $state('');
  let confirmandoEliminar = $state(false);

  // La marca y los últimos cuatro son lo único que publica el backend: no hay
  // token, PAN ni CVV que mostrar ni que enviar.
  const marca = $derived(etiquetaMarca(metodo.marca));
  const titulo = $derived(`${marca} ···· ${metodo.ultimos4}`);

  function abrirEdicionAlias(): void {
    alias = metodo.alias ?? '';
    errorAlias = '';
    editandoAlias = true;
  }

  function cancelarEdicionAlias(): void {
    editandoAlias = false;
    errorAlias = '';
  }

  function guardarAlias(evento: SubmitEvent): void {
    evento.preventDefault();

    const validacion = esquemaAlias.safeParse(alias);
    if (!validacion.success) {
      errorAlias = validacion.error.issues[0]?.message ?? 'Ingresá un alias válido.';
      return;
    }

    errorAlias = '';
    editandoAlias = false;
    onGuardarAlias(validacion.data);
  }

  function confirmarEliminar(): void {
    onEliminar();
  }
</script>

<article class="rounded-lg border p-4">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <CreditCard class="size-4" aria-hidden="true" />
        <h3 class="font-semibold">{titulo}</h3>
        <span class="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {marca}
        </span>
        {#if metodo.predeterminado}
          <span
            class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900"
          >
            <Check class="size-3" aria-hidden="true" />
            Predeterminado
          </span>
        {/if}
      </div>
      <p class="text-sm text-muted-foreground">
        {metodo.alias ? `Alias: ${metodo.alias}` : 'Sin alias'}
      </p>
      <p class="text-xs text-muted-foreground">Agregado el {formatearFecha(metodo.creadoEn)}</p>
    </div>

    <div class="flex flex-wrap items-center gap-1">
      {#if !metodo.predeterminado}
        <Button
          variant="outline"
          size="sm"
          onclick={onPredeterminar}
          disabled={ocupado}
          aria-label={`Marcar ${titulo} como predeterminado`}
        >
          <Star class="size-4" aria-hidden="true" />
          Predeterminar
        </Button>
      {/if}
      <Button
        variant="outline"
        size="sm"
        onclick={abrirEdicionAlias}
        disabled={ocupado}
        aria-label={`Editar alias de ${titulo}`}
      >
        <Pencil class="size-4" aria-hidden="true" />
        Editar alias
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="text-destructive hover:bg-destructive/10"
        onclick={() => (confirmandoEliminar = true)}
        disabled={ocupado}
        aria-label={`Eliminar ${titulo}`}
      >
        <Trash class="size-4" aria-hidden="true" />
        Eliminar
      </Button>
    </div>
  </div>

  {#if editandoAlias}
    <form
      class="mt-3 space-y-2 rounded-md border bg-muted/20 p-3"
      aria-label={`Editar alias de ${titulo}`}
      onsubmit={guardarAlias}
      novalidate
    >
      <Label for={`alias-${metodo.id}`}>Alias</Label>
      <Input
        id={`alias-${metodo.id}`}
        maxlength={LARGO_MAXIMO_ALIAS}
        bind:value={alias}
        disabled={guardandoAlias}
        aria-invalid={Boolean(errorAlias)}
        aria-describedby={errorAlias ? `error-alias-${metodo.id}` : undefined}
      />
      {#if errorAlias}
        <p id={`error-alias-${metodo.id}`} class="text-sm text-destructive">{errorAlias}</p>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={guardandoAlias} aria-busy={guardandoAlias}>
          {#if guardandoAlias}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Guardando…
          {:else}
            Guardar alias
          {/if}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onclick={cancelarEdicionAlias}
          disabled={guardandoAlias}
        >
          Cancelar
        </Button>
      </div>
    </form>
  {/if}

  {#if confirmandoEliminar}
    <div
      class="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
    >
      <p class="mr-auto">¿Eliminar {titulo}?</p>
      <Button
        variant="destructive"
        size="sm"
        onclick={confirmarEliminar}
        disabled={eliminando}
        aria-busy={eliminando}
      >
        {eliminando ? 'Eliminando…' : 'Sí, eliminar'}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onclick={() => (confirmandoEliminar = false)}
        disabled={eliminando}
      >
        <X class="size-4" aria-hidden="true" />
        Cancelar
      </Button>
    </div>
  {/if}
</article>
