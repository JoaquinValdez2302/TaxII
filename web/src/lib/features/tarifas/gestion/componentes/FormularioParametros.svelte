<script lang="ts">
  import { tick, untrack } from 'svelte';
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
    esConflictoDeParametros,
    mensajeDeError
  } from '../errores.js';
  import { erroresDeZod, esquemaParametrosTarifarios } from '../esquemas.js';
  import { formatearImporte } from '../formato.js';
  import type { ParametrosTarifarios, ParametrosTarifariosEntrada } from '../tipos.js';

  type Props = {
    parametros: ParametrosTarifarios | null;
    guardando: boolean;
    error: unknown;
    onGuardar: (datos: ParametrosTarifariosEntrada) => void;
  };

  let { parametros, guardando, error, onGuardar }: Props = $props();

  const ID_TITULO = 'titulo-formulario-parametros';
  const ID_CONFIRMAR = 'parametros-confirmar';
  const ID_GUARDAR = 'parametros-guardar';

  function textoDecimal(valor: number | undefined): string {
    return valor === undefined ? '' : String(valor);
  }

  // La tarjeta se recrea con `{#key version}`: el formulario sólo toma el valor inicial.
  const parametrosIniciales = untrack(() => parametros);

  let moneda = $state(parametrosIniciales?.moneda ?? '');
  let comision = $state(textoDecimal(parametrosIniciales?.comisionPct));
  let baseViaje = $state(textoDecimal(parametrosIniciales?.viaje.base));
  let porKmViaje = $state(textoDecimal(parametrosIniciales?.viaje.porKm));
  let porMinutoViaje = $state(textoDecimal(parametrosIniciales?.viaje.porMinuto));
  let baseCancelacion = $state(textoDecimal(parametrosIniciales?.cargoCancelacion.base));
  let porKmCancelacion = $state(textoDecimal(parametrosIniciales?.cargoCancelacion.porKm));
  let maximoCancelacion = $state(textoDecimal(parametrosIniciales?.cargoCancelacion.maximo));

  let erroresValidacion = $state<Record<string, string>>({});
  let pendiente = $state<ParametrosTarifariosEntrada | null>(null);

  const versionSiguiente = $derived((parametros?.version ?? 0) + 1);
  const erroresServidor = $derived(error ? erroresCampoDe(error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const conflicto = $derived(esConflictoDeParametros(error));
  const codigo = $derived(codigoDeError(error));
  const detalle = $derived(detalleDeError(error));
  const errorGeneral = $derived(
    error && !conflicto && Object.keys(erroresServidor).length === 0 ? mensajeDeError(error) : ''
  );
  const bloqueado = $derived(guardando || pendiente !== null);

  const baseParaMinimo = $derived(
    /^\d+(?:[.,]\d{1,2})?$/.test(baseViaje.trim())
      ? Number(baseViaje.trim().replace(',', '.'))
      : null
  );
  const minimoInformativo = $derived(
    baseParaMinimo !== null && /^[A-Z]{3}$/.test(moneda) && Number.isFinite(baseParaMinimo)
      ? formatearImporte(baseParaMinimo, moneda)
      : null
  );

  async function enviar(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    erroresValidacion = {};

    const validacion = esquemaParametrosTarifarios.safeParse({
      moneda,
      viaje: {
        base: baseViaje,
        porKm: porKmViaje,
        porMinuto: porMinutoViaje
      },
      cargoCancelacion: {
        base: baseCancelacion,
        porKm: porKmCancelacion,
        maximo: maximoCancelacion
      },
      comisionPct: comision
    });

    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    pendiente = validacion.data;
    await tick();
    document.getElementById(ID_CONFIRMAR)?.focus();
  }

  function confirmar(): void {
    if (!pendiente || guardando) {
      return;
    }
    onGuardar(pendiente);
  }

  async function volverAEditar(): Promise<void> {
    pendiente = null;
    await tick();
    document.getElementById(ID_GUARDAR)?.focus();
  }
</script>

<Card>
  <CardHeader>
    <CardTitle id={ID_TITULO} class="text-lg">Nueva versión de los parámetros</CardTitle>
    <CardDescription>
      Reemplazar la versión vigente afecta sólo a las cotizaciones futuras: las ya creadas conservan
      la versión con la que se calcularon. Los importes se guardan en centavos enteros.
    </CardDescription>
  </CardHeader>

  <CardContent>
    <form class="space-y-5" aria-labelledby={ID_TITULO} onsubmit={enviar} novalidate>
      <fieldset class="space-y-4" disabled={bloqueado}>
        <legend class="text-sm font-medium">Moneda y comisión</legend>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <Label for="parametros-moneda">Moneda (ISO)</Label>
            <Input
              id="parametros-moneda"
              bind:value={moneda}
              class="mt-1"
              maxlength={3}
              placeholder="ARS"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo.moneda)}
              aria-describedby={erroresCampo.moneda
                ? 'parametros-moneda-ayuda parametros-moneda-error'
                : 'parametros-moneda-ayuda'}
            />
            <p id="parametros-moneda-ayuda" class="mt-1 text-xs text-muted-foreground">
              Tres letras mayúsculas, por ejemplo ARS.
            </p>
            {#if erroresCampo.moneda}
              <p id="parametros-moneda-error" class="mt-1 text-sm text-destructive">
                {erroresCampo.moneda}
              </p>
            {/if}
          </div>

          <div>
            <Label for="parametros-comision">Comisión (%)</Label>
            <Input
              id="parametros-comision"
              bind:value={comision}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo.comisionPct)}
              aria-describedby={erroresCampo.comisionPct
                ? 'parametros-comision-ayuda parametros-comision-error'
                : 'parametros-comision-ayuda'}
            />
            <p id="parametros-comision-ayuda" class="mt-1 text-xs text-muted-foreground">
              Entre 0 y 100. Si se omite en el contrato, el servidor usa 20.
            </p>
            {#if erroresCampo.comisionPct}
              <p id="parametros-comision-error" class="mt-1 text-sm text-destructive">
                {erroresCampo.comisionPct}
              </p>
            {/if}
          </div>
        </div>
      </fieldset>

      <fieldset class="space-y-4" disabled={bloqueado}>
        <legend class="text-sm font-medium">Tarifa del viaje</legend>

        <div class="grid gap-4 sm:grid-cols-3">
          <div>
            <Label for="parametros-viaje-base">Base del viaje</Label>
            <Input
              id="parametros-viaje-base"
              bind:value={baseViaje}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['viaje.base'])}
              aria-describedby={erroresCampo['viaje.base']
                ? 'parametros-viaje-base-error'
                : undefined}
            />
            {#if erroresCampo['viaje.base']}
              <p id="parametros-viaje-base-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['viaje.base']}
              </p>
            {/if}
          </div>

          <div>
            <Label for="parametros-viaje-por-km">Valor por kilómetro del viaje</Label>
            <Input
              id="parametros-viaje-por-km"
              bind:value={porKmViaje}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['viaje.porKm'])}
              aria-describedby={erroresCampo['viaje.porKm']
                ? 'parametros-viaje-por-km-error'
                : undefined}
            />
            {#if erroresCampo['viaje.porKm']}
              <p id="parametros-viaje-por-km-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['viaje.porKm']}
              </p>
            {/if}
          </div>

          <div>
            <Label for="parametros-viaje-por-minuto">Valor por minuto del viaje</Label>
            <Input
              id="parametros-viaje-por-minuto"
              bind:value={porMinutoViaje}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['viaje.porMinuto'])}
              aria-describedby={erroresCampo['viaje.porMinuto']
                ? 'parametros-viaje-por-minuto-error'
                : undefined}
            />
            {#if erroresCampo['viaje.porMinuto']}
              <p id="parametros-viaje-por-minuto-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['viaje.porMinuto']}
              </p>
            {/if}
          </div>
        </div>

        <p class="text-xs text-muted-foreground">
          El mínimo publicado
          {#if minimoInformativo}
            será <span class="font-medium text-foreground">{minimoInformativo}</span>
          {:else}
            se deriva de la base
          {/if}
          y no se envía: el servidor lo calcula.
        </p>
      </fieldset>

      <fieldset class="space-y-4" disabled={bloqueado}>
        <legend class="text-sm font-medium">Cargo por cancelación</legend>

        <div class="grid gap-4 sm:grid-cols-3">
          <div>
            <Label for="parametros-cancelacion-base">Base del cargo por cancelación</Label>
            <Input
              id="parametros-cancelacion-base"
              bind:value={baseCancelacion}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['cargoCancelacion.base'])}
              aria-describedby={erroresCampo['cargoCancelacion.base']
                ? 'parametros-cancelacion-base-error'
                : undefined}
            />
            {#if erroresCampo['cargoCancelacion.base']}
              <p id="parametros-cancelacion-base-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['cargoCancelacion.base']}
              </p>
            {/if}
          </div>

          <div>
            <Label for="parametros-cancelacion-por-km">
              Valor por kilómetro del cargo por cancelación
            </Label>
            <Input
              id="parametros-cancelacion-por-km"
              bind:value={porKmCancelacion}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['cargoCancelacion.porKm'])}
              aria-describedby={erroresCampo['cargoCancelacion.porKm']
                ? 'parametros-cancelacion-por-km-error'
                : undefined}
            />
            {#if erroresCampo['cargoCancelacion.porKm']}
              <p id="parametros-cancelacion-por-km-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['cargoCancelacion.porKm']}
              </p>
            {/if}
          </div>

          <div>
            <Label for="parametros-cancelacion-maximo">Tope del cargo por cancelación</Label>
            <Input
              id="parametros-cancelacion-maximo"
              bind:value={maximoCancelacion}
              class="mt-1"
              inputmode="decimal"
              autocomplete="off"
              spellcheck="false"
              disabled={bloqueado}
              aria-invalid={Boolean(erroresCampo['cargoCancelacion.maximo'])}
              aria-describedby={erroresCampo['cargoCancelacion.maximo']
                ? 'parametros-cancelacion-maximo-error'
                : undefined}
            />
            {#if erroresCampo['cargoCancelacion.maximo']}
              <p id="parametros-cancelacion-maximo-error" class="mt-1 text-sm text-destructive">
                {erroresCampo['cargoCancelacion.maximo']}
              </p>
            {/if}
          </div>
        </div>
        <p class="text-xs text-muted-foreground">
          El tope debe ser mayor que cero y limita el cargo final de una cancelación.
        </p>
      </fieldset>

      {#if conflicto}
        <div
          role="alert"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <ShieldAlert class="size-4" aria-hidden="true" />
            No se pudo crear la versión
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

      {#if pendiente}
        <div
          role="group"
          aria-label="Confirmar nueva versión"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950"
        >
          <p class="font-medium">¿Crear la versión {versionSiguiente}?</p>
          <p class="mt-1">
            Las cotizaciones futuras van a usar estos valores. La versión vigente se cierra y queda
            registrada con su fecha de fin.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <Button
              id={ID_CONFIRMAR}
              type="button"
              onclick={confirmar}
              disabled={guardando}
              aria-busy={guardando}
            >
              {#if guardando}
                <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                Creando versión…
              {:else}
                Confirmar y crear versión
              {/if}
            </Button>
            <Button type="button" variant="outline" onclick={volverAEditar} disabled={guardando}>
              Volver a editar
            </Button>
          </div>
        </div>
      {:else}
        <div class="flex flex-wrap items-center gap-2">
          <Button id={ID_GUARDAR} type="submit" disabled={guardando}>Guardar cambios</Button>
          <span class="text-xs text-muted-foreground">
            Se pedirá una confirmación antes de crear la versión {versionSiguiente}.
          </span>
        </div>
      {/if}
    </form>
  </CardContent>
</Card>
