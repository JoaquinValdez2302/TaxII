<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, Route, UserPlus } from '@lucide/svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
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
  import { opcionesDireccionesFrecuentes } from '$lib/features/clientes/queries.js';
  import CampoPunto from '$lib/features/despacho/componentes/CampoPunto.svelte';
  import MapaPuntos from '$lib/mapa/MapaPuntos.svelte';
  import { ETIQUETAS_REGLA_REPARTO } from '$lib/features/tarifas/estado.js';
  import { formatearImporte } from '$lib/features/tarifas/formato.js';
  import { detalleDeError, erroresCampoDe, mensajeDeIncorporacion } from '../errores.js';
  import { erroresDeZod, esCotizacionUtilizable, esquemaIncorporacion } from '../esquemas.js';
  import { formatearDistancia, formatearDuracion } from '../formato.js';
  import {
    usarMutacionCotizarIncorporacion,
    usarMutacionIncorporarPasajero
  } from '../mutaciones.js';
  import type { CotizacionIncorporacion } from '../tipos.js';

  const direcciones = createQuery(() => opcionesDireccionesFrecuentes());
  const cotizar = usarMutacionCotizarIncorporacion();
  const incorporar = usarMutacionIncorporarPasajero();

  const viajeDeUrl = page.url.searchParams.get('viaje')?.trim() ?? '';

  let viajeId = $state(viajeDeUrl);
  let origenLatitud = $state('');
  let origenLongitud = $state('');
  let origenDireccion = $state('');
  let destinoLatitud = $state('');
  let destinoLongitud = $state('');
  let destinoDireccion = $state('');
  let erroresValidacion = $state<Record<string, string>>({});
  let resultado = $state<{ firma: string; cotizacion: CotizacionIncorporacion } | null>(null);
  let claveIncorporacion = $state<string | null>(null);

  const direccionesUsables = $derived(
    (direcciones.data ?? []).filter(
      (direccion) => direccion.latitud !== null && direccion.longitud !== null
    )
  );

  // La cotización pertenece a una combinación exacta de viaje y puntos. Cualquier cambio en el
  // formulario la vuelve a marcar como no vigente sin necesidad de borrarla a mano.
  const firma = $derived(
    [
      viajeId,
      origenLatitud,
      origenLongitud,
      origenDireccion,
      destinoLatitud,
      destinoLongitud,
      destinoDireccion
    ].join('|')
  );
  const cotizacion = $derived(resultado && resultado.firma === firma ? resultado.cotizacion : null);
  const cotizacionLista = $derived(cotizacion !== null && esCotizacionUtilizable(cotizacion));

  const erroresCotizar = $derived(cotizar.isError ? erroresCampoDe(cotizar.error) : {});
  const erroresIncorporar = $derived(incorporar.isError ? erroresCampoDe(incorporar.error) : {});
  const erroresCampo = $derived({
    ...erroresCotizar,
    ...erroresIncorporar,
    ...erroresValidacion
  });
  const errorCotizacion = $derived(
    cotizar.isError && Object.keys(erroresCotizar).length === 0
      ? mensajeDeIncorporacion(cotizar.error)
      : ''
  );
  const errorIncorporacion = $derived(
    incorporar.isError && Object.keys(erroresIncorporar).length === 0
      ? mensajeDeIncorporacion(incorporar.error)
      : ''
  );

  function puntos() {
    return {
      origen: {
        latitud: origenLatitud,
        longitud: origenLongitud,
        direccion: origenDireccion
      },
      destino: {
        latitud: destinoLatitud,
        longitud: destinoLongitud,
        direccion: destinoDireccion
      }
    };
  }

  function validar() {
    erroresValidacion = {};
    return esquemaIncorporacion.safeParse({ viajeId, ...puntos() });
  }

  function alEditar(): void {
    if (cotizar.isError) {
      cotizar.reset();
    }
    if (incorporar.isError) {
      incorporar.reset();
    }
  }

  function cotizarViaje(): void {
    cotizar.reset();
    incorporar.reset();
    resultado = null;

    const validacion = validar();
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    const firmaSolicitada = firma;
    const { viajeId: id, origen, destino } = validacion.data;
    cotizar.mutate(
      { viajeId: id, datos: { origen, destino } },
      {
        onSuccess: (respuesta) => {
          if (firma === firmaSolicitada && esCotizacionUtilizable(respuesta)) {
            resultado = { firma: firmaSolicitada, cotizacion: respuesta };
          }
        }
      }
    );
  }

  function sumarme(evento: SubmitEvent): void {
    evento.preventDefault();
    incorporar.reset();
    cotizar.reset();

    const validacion = validar();
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    if (!cotizacion || !esCotizacionUtilizable(cotizacion)) {
      erroresValidacion = { formulario: 'Cotizá el viaje antes de sumarte.' };
      return;
    }

    const { viajeId: id, origen, destino } = validacion.data;
    // La misma clave sobrevive a un fallo para no incorporar dos veces al mismo pasajero.
    const clave = claveIncorporacion ?? crearClaveIdempotencia();
    claveIncorporacion = clave;

    incorporar.mutate(
      { viajeId: id, datos: { origen, destino }, claveIdempotencia: clave },
      {
        onSuccess: () => {
          claveIncorporacion = null;
          resultado = null;
          void goto(`/pasajero/viaje/${encodeURIComponent(id)}`);
        }
      }
    );
  }

  function textoDesvio(metros: number | undefined): string {
    return metros === undefined ? 'Sin desvío informado' : `+${formatearDistancia(metros)}`;
  }

  function textoDemora(segundos: number | undefined): string {
    return segundos === undefined ? 'Sin demora informada' : `+${formatearDuracion(segundos)}`;
  }
</script>

<form
  class="space-y-6"
  onsubmit={sumarme}
  oninput={alEditar}
  onchange={alEditar}
  novalidate
  aria-label="Sumarme a un viaje compartido"
>
  <Card>
    <CardHeader>
      <CardTitle class="text-lg">El viaje al que te sumás</CardTitle>
      <CardDescription>
        Pegá el identificador que te compartió el pasajero principal. Si abriste el enlace, ya viene
        cargado.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      {#if viajeDeUrl}
        <p
          role="status"
          class="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900"
        >
          Cargamos el identificador desde el enlace que compartieron.
        </p>
      {/if}

      <div class="space-y-2">
        <Label for="incorporacion-viaje">Identificador del viaje</Label>
        <Input
          id="incorporacion-viaje"
          bind:value={viajeId}
          placeholder="0f8fad5b-d9cb-469f-a165-70867728950e"
          autocomplete="off"
          spellcheck="false"
          aria-invalid={Boolean(erroresCampo.viajeId)}
          aria-describedby={erroresCampo.viajeId ? 'error-incorporacion-viaje' : undefined}
        />
        {#if erroresCampo.viajeId}
          <p id="error-incorporacion-viaje" class="text-sm text-destructive">
            {erroresCampo.viajeId}
          </p>
        {:else}
          <p class="text-xs text-muted-foreground">
            Es el UUID del viaje. No hace falta que seas el pasajero principal.
          </p>
        {/if}
      </div>
    </CardContent>
  </Card>

  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Tu origen y destino</CardTitle>
      <CardDescription>
        Elegí en el mapa dónde querés que te busquen y adónde vas. También podés usar una dirección
        guardada o tu ubicación actual.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      {#if direcciones.isError}
        <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No pudimos cargar tus direcciones guardadas. Podés elegir los puntos en el mapa.
        </p>
      {/if}

      <MapaPuntos
        bind:origenLatitud
        bind:origenLongitud
        bind:origenDireccion
        bind:destinoLatitud
        bind:destinoLongitud
        bind:destinoDireccion
      />

      <CampoPunto
        titulo="Origen"
        id="origen"
        bind:latitud={origenLatitud}
        bind:longitud={origenLongitud}
        bind:direccion={origenDireccion}
        direcciones={direccionesUsables}
        {erroresCampo}
      />

      <CampoPunto
        titulo="Destino"
        id="destino"
        bind:latitud={destinoLatitud}
        bind:longitud={destinoLongitud}
        bind:direccion={destinoDireccion}
        direcciones={direccionesUsables}
        {erroresCampo}
      />
    </CardContent>
  </Card>

  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Cotización e incorporación</CardTitle>
      <CardDescription>
        Primero cotizá el desvío y el precio por pasajero. Recién después podés confirmar.
      </CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      <Button
        type="button"
        variant="outline"
        onclick={cotizarViaje}
        disabled={cotizar.isPending || incorporar.isPending}
        aria-busy={cotizar.isPending}
      >
        {#if cotizar.isPending}
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          Calculando…
        {:else}
          <Route class="size-4" aria-hidden="true" />
          Cotizar
        {/if}
      </Button>

      {#if cotizacion && cotizacionLista}
        <div
          role="status"
          class="grid gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 sm:grid-cols-2"
        >
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Importe por pasajero</p>
            <p class="text-lg font-semibold">
              {formatearImporte(cotizacion.importe, cotizacion.moneda)}
            </p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Reparto</p>
            <p class="font-medium">{ETIQUETAS_REGLA_REPARTO[cotizacion.reglaReparto]}</p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Desvío sobre la ruta actual</p>
            <p class="font-medium">{textoDesvio(cotizacion.desvioMetros)}</p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Demora estimada</p>
            <p class="font-medium">{textoDemora(cotizacion.demoraSegundos)}</p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Pasajeros después de sumarte</p>
            <p class="font-medium">
              {cotizacion.cantidadPasajeros} de {cotizacion.capacidadPasajeros}
            </p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-sky-700">Lugares libres después</p>
            <p class="font-medium">{cotizacion.lugaresDisponibles}</p>
          </div>
        </div>
      {:else if !cotizar.isPending && !errorCotizacion}
        <p class="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          Todavía no cotizamos este viaje. Completá el identificador y tus puntos, después tocá
          Cotizar.
        </p>
      {/if}

      {#if errorCotizacion}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorCotizacion}
          {#if detalleDeError(cotizar.error)}
            <span class="mt-1 block text-xs text-destructive/80">
              {detalleDeError(cotizar.error)}
            </span>
          {/if}
        </p>
      {/if}

      <div class="space-y-3 border-t pt-4">
        <p class="text-sm text-muted-foreground">
          Al sumarte compartís el viaje y el conductor con el pasajero principal. El cobro es
          simulado y se registra al finalizar.
        </p>

        <Button
          type="submit"
          disabled={!cotizacionLista || cotizar.isPending || incorporar.isPending}
          aria-busy={incorporar.isPending}
        >
          {#if incorporar.isPending}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Sumándome…
          {:else}
            <UserPlus class="size-4" aria-hidden="true" />
            Sumarme
          {/if}
        </Button>

        {#if !cotizacionLista && !incorporar.isPending}
          <p class="text-xs text-muted-foreground">
            Cotizá el viaje para habilitar la incorporación.
          </p>
        {/if}

        {#if erroresCampo.formulario}
          <p class="text-sm text-destructive">{erroresCampo.formulario}</p>
        {/if}

        {#if errorIncorporacion}
          <p
            role="alert"
            class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {errorIncorporacion}
            {#if detalleDeError(incorporar.error)}
              <span class="mt-1 block text-xs text-destructive/80">
                {detalleDeError(incorporar.error)}
              </span>
            {/if}
          </p>
        {/if}
      </div>
    </CardContent>
  </Card>
</form>
