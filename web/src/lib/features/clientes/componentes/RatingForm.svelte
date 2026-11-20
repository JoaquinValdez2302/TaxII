<script lang="ts">
  import { LoaderCircle, Star } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import { erroresDeZod, esquemaCalificacion } from '../esquemas.js';
  import { erroresCampoDe, mensajeDeError } from '../errores.js';
  import { usarMutacionCalificarConductor } from '../mutaciones.js';
  import type { CalificacionConductor } from '../tipos.js';

  type Props = {
    viajeId: string;
    onCalificada: (calificacion: CalificacionConductor) => void;
    onCancelar: () => void;
  };

  let { viajeId, onCalificada, onCancelar }: Props = $props();

  const mutacion = usarMutacionCalificarConductor();

  let puntaje = $state(0);
  let comentario = $state('');
  let erroresValidacion = $state<Record<string, string>>({});
  let claveCalificacion = $state<string | null>(null);

  const estrellas = [1, 2, 3, 4, 5];
  const erroresServidor = $derived(mutacion.isError ? erroresCampoDe(mutacion.error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const errorGeneral = $derived(
    mutacion.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(mutacion.error)
      : ''
  );

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    mutacion.reset();

    const validacion = esquemaCalificacion.safeParse({ viajeId, puntaje, comentario });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    // La misma clave sobrevive a un fallo de red para no enviar dos calificaciones.
    const clave = claveCalificacion ?? crearClaveIdempotencia();
    claveCalificacion = clave;

    mutacion.mutate(
      {
        datos: validacion.data,
        claveIdempotencia: clave
      },
      { onSuccess: onCalificada }
    );
  }
</script>

<form
  class="space-y-4 rounded-lg border bg-muted/20 p-4"
  onsubmit={enviar}
  novalidate
  aria-label="Calificar viaje"
>
  <fieldset class="space-y-2">
    <legend class="text-sm font-medium">Puntaje</legend>
    <div class="flex items-center gap-1" role="group" aria-label="Estrellas">
      {#each estrellas as estrella (estrella)}
        <button
          type="button"
          class="rounded-md p-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          aria-label={`${estrella} ${estrella === 1 ? 'estrella' : 'estrellas'}`}
          aria-pressed={puntaje === estrella}
          onclick={() => (puntaje = estrella)}
          disabled={mutacion.isPending}
        >
          <Star
            class={estrella <= puntaje
              ? 'size-7 fill-current text-amber-500'
              : 'size-7 text-muted-foreground/40'}
            aria-hidden="true"
          />
        </button>
      {/each}
      <span class="ml-2 text-sm text-muted-foreground">
        {puntaje > 0 ? `${puntaje}/5` : 'Elegí un puntaje'}
      </span>
    </div>
    {#if erroresCampo.puntaje}
      <p class="text-sm text-destructive">{erroresCampo.puntaje}</p>
    {/if}
  </fieldset>

  <div class="space-y-2">
    <Label for="calificacion-comentario">Comentario (opcional)</Label>
    <Textarea
      id="calificacion-comentario"
      placeholder="Contanos cómo fue el viaje…"
      maxlength={500}
      bind:value={comentario}
      disabled={mutacion.isPending}
      aria-invalid={Boolean(erroresCampo.comentario)}
      aria-describedby={erroresCampo.comentario ? 'error-calificacion-comentario' : undefined}
    />
    {#if erroresCampo.comentario}
      <p id="error-calificacion-comentario" class="text-sm text-destructive">
        {erroresCampo.comentario}
      </p>
    {:else}
      <p class="text-xs text-muted-foreground">Máximo 500 caracteres.</p>
    {/if}
  </div>

  {#if errorGeneral}
    <p
      role="alert"
      class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {errorGeneral}
    </p>
  {/if}

  <div class="flex flex-wrap items-center gap-2">
    <Button
      type="submit"
      disabled={mutacion.isPending || puntaje === 0}
      aria-busy={mutacion.isPending}
    >
      {#if mutacion.isPending}
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Enviando…
      {:else}
        Enviar calificación
      {/if}
    </Button>
    <Button type="button" variant="ghost" onclick={onCancelar} disabled={mutacion.isPending}>
      Cancelar
    </Button>
  </div>
</form>
