<script lang="ts">
  import { LoaderCircle, ShieldAlert } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import { ETIQUETAS_HABILITACION, OPCIONES_HABILITACION } from '$lib/features/admin/estado.js';
  import {
    codigoDeError,
    detalleDeError,
    erroresCampoDe,
    esConflictoDeHabilitacion,
    mensajeDeError
  } from '$lib/features/admin/errores.js';
  import type { EstadoHabilitacion } from '$lib/features/admin/tipos.js';
  import {
    erroresDeZod,
    esquemaHabilitacion,
    type DatosHabilitacion
  } from '$lib/features/admin/validacion.js';
  import BadgeHabilitacion from './BadgeHabilitacion.svelte';

  type Props = {
    /** «Revisar habilitación del conductor» o «…del vehículo». */
    titulo: string;
    /** Persona o vehículo sobre el que se decide. */
    sujeto: string;
    estadoActual: EstadoHabilitacion;
    motivoActual: string | null;
    guardando: boolean;
    error: unknown;
    onGuardar: (datos: DatosHabilitacion) => void;
    onCancelar: () => void;
  };

  let {
    titulo,
    sujeto,
    estadoActual,
    motivoActual,
    guardando,
    error,
    onGuardar,
    onCancelar
  }: Props = $props();

  const ID_TITULO = 'titulo-formulario-habilitacion';
  const ID_MOTIVO = 'habilitacion-motivo';
  const ID_AYUDA_MOTIVO = 'ayuda-motivo-habilitacion';
  const ID_ERROR_MOTIVO = 'error-motivo-habilitacion';

  let estado = $state<EstadoHabilitacion>('habilitado');
  let motivo = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const erroresServidor = $derived(error ? erroresCampoDe(error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const conflicto = $derived(esConflictoDeHabilitacion(error));
  const codigo = $derived(codigoDeError(error));
  const detalle = $derived(detalleDeError(error));
  const errorGeneral = $derived(
    error && !conflicto && Object.keys(erroresServidor).length === 0 ? mensajeDeError(error) : ''
  );
  const descripcionMotivo = $derived(
    erroresCampo.motivo ? `${ID_AYUDA_MOTIVO} ${ID_ERROR_MOTIVO}` : ID_AYUDA_MOTIVO
  );

  // El formulario aparece debajo de la tarjeta: llevar el foco permite seguir
  // con el teclado sin tabular por toda la lista.
  $effect(() => {
    document.getElementById(ID_MOTIVO)?.focus();
  });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaHabilitacion.safeParse({ estado, motivo });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onGuardar(validacion.data);
  }
</script>

<Card>
  <CardHeader>
    <CardTitle id={ID_TITULO} class="text-lg">{titulo}</CardTitle>
    <CardDescription>
      {sujeto}. La decisión queda registrada con tu usuario, el motivo y la fecha.
    </CardDescription>
  </CardHeader>

  <CardContent>
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <span class="text-muted-foreground">Estado actual:</span>
      <BadgeHabilitacion estado={estadoActual} />
      <span class="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
        Motivo actual: {motivoActual ?? 'sin motivo registrado'}
      </span>
    </div>

    <form class="mt-4 space-y-4" aria-labelledby={ID_TITULO} onsubmit={enviar} novalidate>
      <div>
        <Label for="habilitacion-estado">Nuevo estado</Label>
        <Select id="habilitacion-estado" bind:value={estado} class="mt-1" disabled={guardando}>
          {#each OPCIONES_HABILITACION as opcion (opcion.valor)}
            {#if opcion.valor !== 'todas'}
              <option value={opcion.valor}>{opcion.etiqueta}</option>
            {/if}
          {/each}
        </Select>
        <p class="mt-1 text-xs text-muted-foreground">
          Habilitar exige documentación vigente; el servidor rechaza el cambio si falta.
        </p>
        {#if erroresCampo.estado}
          <p class="mt-1 text-sm text-destructive">{erroresCampo.estado}</p>
        {/if}
      </div>

      <div>
        <Label for="habilitacion-motivo">Motivo de la decisión</Label>
        <Textarea
          id={ID_MOTIVO}
          bind:value={motivo}
          class="mt-1"
          placeholder="Detallá qué revisaste o qué falta corregir."
          maxlength={300}
          disabled={guardando}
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

      {#if conflicto}
        <div
          role="alert"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <ShieldAlert class="size-4" aria-hidden="true" />
            No se puede habilitar todavía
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
        <div
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <p>{errorGeneral}</p>
          {#if detalle}
            <p class="mt-1 text-xs text-destructive/80">{detalle}</p>
          {/if}
        </div>
      {/if}

      <div class="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={guardando} aria-busy={guardando}>
          {#if guardando}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Guardando…
          {:else}
            Guardar decisión
          {/if}
        </Button>
        <Button type="button" variant="outline" onclick={onCancelar} disabled={guardando}>
          Cancelar
        </Button>
        <span class="text-xs text-muted-foreground">
          Se enviará «{ETIQUETAS_HABILITACION[estado]}» como nuevo estado.
        </span>
      </div>
    </form>
  </CardContent>
</Card>
