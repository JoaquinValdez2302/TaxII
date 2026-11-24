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
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import {
    codigoDeError,
    detalleDeError,
    erroresCampoDe,
    esConflictoDeLiquidacion,
    esPeriodoInvalido,
    mensajeDeError,
    pistaDeLiquidacion
  } from '../../errores.js';
  import { erroresDeZod } from '../../esquemas.js';
  import { esquemaLiquidacion } from '../esquemas.js';
  import type { LiquidacionEntrada } from '../tipos.js';

  type Props = {
    enviando: boolean;
    error: unknown;
    onCrear: (datos: LiquidacionEntrada) => void;
  };

  let { enviando, error, onCrear }: Props = $props();

  const ID_TITULO = 'liquidacion-formulario-titulo';
  const ID_CONDUCTOR = 'liquidacion-conductor';
  const ID_DESDE = 'liquidacion-desde';
  const ID_HASTA = 'liquidacion-hasta';
  const ID_AYUDA_CONDUCTOR = 'liquidacion-conductor-ayuda';
  const ID_ERROR_CONDUCTOR = 'liquidacion-conductor-error';
  const ID_AYUDA_DIAS = 'liquidacion-dias-ayuda';
  const ID_ERROR_DESDE = 'liquidacion-desde-error';
  const ID_ERROR_HASTA = 'liquidacion-hasta-error';

  let conductorUsuarioId = $state('');
  let desde = $state('');
  let hasta = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const erroresServidor = $derived(error ? erroresCampoDe(error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const conflicto = $derived(esConflictoDeLiquidacion(error) || esPeriodoInvalido(error));
  const codigo = $derived(codigoDeError(error));
  const pista = $derived(pistaDeLiquidacion(error));
  const detalle = $derived(detalleDeError(error));
  const errorGeneral = $derived(
    error && !conflicto && Object.keys(erroresServidor).length === 0 ? mensajeDeError(error) : ''
  );

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaLiquidacion.safeParse({ conductorUsuarioId, desde, hasta });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onCrear(validacion.data);
  }
</script>

<Card>
  <CardHeader>
    <CardTitle id={ID_TITULO} class="text-lg">Nueva liquidación</CardTitle>
    <CardDescription>
      Liquida las órdenes de viaje del conductor capturadas dentro del período. Sólo se incluyen
      órdenes capturadas o con reintegro parcial que todavía no pertenezcan a otra liquidación; los
      cargos por cancelación no se liquidan.
    </CardDescription>
  </CardHeader>

  <CardContent>
    <form class="space-y-4" aria-labelledby={ID_TITULO} onsubmit={enviar} novalidate>
      <div class="grid gap-4 lg:grid-cols-3">
        <div class="lg:col-span-1">
          <Label for={ID_CONDUCTOR}>Conductor (UUID)</Label>
          <Input
            id={ID_CONDUCTOR}
            bind:value={conductorUsuarioId}
            class="mt-1"
            maxlength={36}
            placeholder="00000000-0000-4000-8000-000000000000"
            autocomplete="off"
            spellcheck="false"
            disabled={enviando}
            aria-invalid={Boolean(erroresCampo.conductorUsuarioId)}
            aria-describedby={erroresCampo.conductorUsuarioId
              ? `${ID_AYUDA_CONDUCTOR} ${ID_ERROR_CONDUCTOR}`
              : ID_AYUDA_CONDUCTOR}
          />
          <p id={ID_AYUDA_CONDUCTOR} class="mt-1 text-xs text-muted-foreground">
            El conductor que se liquida. No se acepta el rol ni el usuario del actor.
          </p>
          {#if erroresCampo.conductorUsuarioId}
            <p id={ID_ERROR_CONDUCTOR} class="mt-1 text-sm text-destructive">
              {erroresCampo.conductorUsuarioId}
            </p>
          {/if}
        </div>

        <div>
          <Label for={ID_DESDE}>Desde del período a liquidar (AAAA-MM-DD)</Label>
          <Input
            id={ID_DESDE}
            bind:value={desde}
            class="mt-1"
            maxlength={10}
            inputmode="numeric"
            placeholder="2026-11-01"
            autocomplete="off"
            spellcheck="false"
            disabled={enviando}
            aria-invalid={Boolean(erroresCampo.desde)}
            aria-describedby={erroresCampo.desde
              ? `${ID_AYUDA_DIAS} ${ID_ERROR_DESDE}`
              : ID_AYUDA_DIAS}
          />
          {#if erroresCampo.desde}
            <p id={ID_ERROR_DESDE} class="mt-1 text-sm text-destructive">{erroresCampo.desde}</p>
          {/if}
        </div>

        <div>
          <Label for={ID_HASTA}>Hasta del período a liquidar (AAAA-MM-DD)</Label>
          <Input
            id={ID_HASTA}
            bind:value={hasta}
            class="mt-1"
            maxlength={10}
            inputmode="numeric"
            placeholder="2026-11-21"
            autocomplete="off"
            spellcheck="false"
            disabled={enviando}
            aria-invalid={Boolean(erroresCampo.hasta)}
            aria-describedby={erroresCampo.hasta
              ? `${ID_AYUDA_DIAS} ${ID_ERROR_HASTA}`
              : ID_AYUDA_DIAS}
          />
          {#if erroresCampo.hasta}
            <p id={ID_ERROR_HASTA} class="mt-1 text-sm text-destructive">{erroresCampo.hasta}</p>
          {/if}
        </div>
      </div>

      <p id={ID_AYUDA_DIAS} class="text-xs text-muted-foreground">
        Días inclusivos en UTC. La fecha final no puede ser anterior a la inicial y el período no
        puede superar los 366 días.
      </p>

      {#if conflicto}
        <div
          role="alert"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <ShieldAlert class="size-4" aria-hidden="true" />
            No se pudo crear la liquidación
          </p>
          <p class="mt-1">{mensajeDeError(error)}</p>
          {#if pista}
            <p class="mt-1 text-xs text-amber-900/90">{pista}</p>
          {/if}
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
        <Button type="submit" disabled={enviando} aria-busy={enviando}>
          {#if enviando}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Creando liquidación…
          {:else}
            Crear liquidación
          {/if}
        </Button>
        <span class="text-xs text-muted-foreground">
          Si el servidor ya tiene una liquidación para ese conductor y período, se muestra la
          existente sin recalcularla.
        </span>
      </div>
    </form>
  </CardContent>
</Card>
