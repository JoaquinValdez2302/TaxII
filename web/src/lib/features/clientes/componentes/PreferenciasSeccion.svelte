<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle, Save } from '@lucide/svelte';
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
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    CANALES_COMUNICACION,
    ETIQUETAS_CANAL_COMUNICACION,
    ETIQUETAS_TIPO_VEHICULO,
    TIPOS_VEHICULO
  } from '../constantes.js';
  import { erroresDeZod, esquemaPreferencias } from '../esquemas.js';
  import {
    detalleDeError,
    erroresCampoDe,
    esPerfilNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { usarMutacionPreferenciasCliente } from '../mutaciones.js';
  import { opcionesPreferenciasCliente } from '../queries.js';

  const consulta = createQuery(() => opcionesPreferenciasCliente());
  const mutacion = usarMutacionPreferenciasCliente();

  let tipoVehiculo = $state<'auto' | 'moto' | 'cualquiera'>('cualquiera');
  let canalComunicacion = $state<'email' | 'push' | 'sms'>('email');
  let requiereAccesibilidad = $state(false);
  let detalleAccesibilidad = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const perfilNoExiste = $derived(consulta.isError && esPerfilNoEncontrado(consulta.error));
  const errorCarga = $derived(consulta.isError && !perfilNoExiste ? consulta.error : null);

  $effect(() => {
    const preferencias = consulta.data;
    if (preferencias) {
      tipoVehiculo = preferencias.tipoVehiculo;
      canalComunicacion = preferencias.canalComunicacion;
      requiereAccesibilidad = preferencias.requiereAccesibilidad;
      detalleAccesibilidad = preferencias.detalleAccesibilidad ?? '';
    }
  });

  const erroresServidor = $derived(mutacion.isError ? erroresCampoDe(mutacion.error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const errorGeneral = $derived(
    mutacion.isError && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(mutacion.error)
      : ''
  );
  const detalleError = $derived(
    mutacion.isError && Object.keys(erroresServidor).length === 0
      ? detalleDeError(mutacion.error)
      : undefined
  );

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    erroresValidacion = {};
    mutacion.reset();

    const validacion = esquemaPreferencias.safeParse({
      tipoVehiculo,
      canalComunicacion,
      requiereAccesibilidad,
      detalleAccesibilidad
    });

    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    mutacion.mutate(validacion.data);
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Preferencias de viaje</CardTitle>
    <CardDescription>
      Elegí el tipo de vehículo, cómo querés recibir avisos y si necesitás accesibilidad.
    </CardDescription>
  </CardHeader>

  <CardContent>
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando preferencias…
      </p>
    {:else if perfilNoExiste}
      <EmptyState
        titulo="Primero completá tu perfil"
        descripcion="Las preferencias se habilitan cuando existe el perfil de pasajero."
      >
        <a
          href="#perfil"
          class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Ir a mi perfil
        </a>
      </EmptyState>
    {:else if errorCarga}
      <ErrorState
        mensaje={mensajeDeError(errorCarga)}
        detalle={detalleDeError(errorCarga)}
        reintentando={consulta.isFetching}
        onReintentar={() => void consulta.refetch()}
      />
    {:else}
      <form class="space-y-5" onsubmit={enviar} novalidate>
        {#if errorGeneral}
          <div
            role="alert"
            class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <p>{errorGeneral}</p>
            {#if detalleError}
              <p class="mt-1 text-xs text-destructive/80">{detalleError}</p>
            {/if}
          </div>
        {/if}

        {#if mutacion.isSuccess}
          <p
            role="status"
            class="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            <CircleCheck class="size-4" aria-hidden="true" />
            Preferencias guardadas correctamente.
          </p>
        {/if}

        <div class="grid gap-5 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="tipoVehiculo">Tipo de vehículo</Label>
            <Select id="tipoVehiculo" bind:value={tipoVehiculo} disabled={mutacion.isPending}>
              {#each TIPOS_VEHICULO as opcion (opcion)}
                <option value={opcion}>{ETIQUETAS_TIPO_VEHICULO[opcion]}</option>
              {/each}
            </Select>
          </div>

          <div class="space-y-2">
            <Label for="canalComunicacion">Canal de comunicación</Label>
            <Select
              id="canalComunicacion"
              bind:value={canalComunicacion}
              disabled={mutacion.isPending}
            >
              {#each CANALES_COMUNICACION as opcion (opcion)}
                <option value={opcion}>{ETIQUETAS_CANAL_COMUNICACION[opcion]}</option>
              {/each}
            </Select>
          </div>
        </div>

        <div class="space-y-3 rounded-lg border p-4">
          <label class="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              class="mt-0.5 size-4 rounded border-input accent-primary"
              bind:checked={requiereAccesibilidad}
              disabled={mutacion.isPending}
            />
            <span>
              <span class="font-medium">Requiero accesibilidad</span>
              <span class="block text-muted-foreground">
                Por ejemplo, rampa, silla de ruedas o espacio para equipaje especial.
              </span>
            </span>
          </label>

          {#if requiereAccesibilidad}
            <div class="space-y-2">
              <Label for="detalleAccesibilidad">Detalle de accesibilidad (opcional)</Label>
              <Textarea
                id="detalleAccesibilidad"
                placeholder="Contanos qué necesitás…"
                maxlength={200}
                bind:value={detalleAccesibilidad}
                disabled={mutacion.isPending}
                aria-invalid={Boolean(erroresCampo.detalleAccesibilidad)}
                aria-describedby={erroresCampo.detalleAccesibilidad
                  ? 'error-detalleAccesibilidad'
                  : undefined}
              />
              {#if erroresCampo.detalleAccesibilidad}
                <p id="error-detalleAccesibilidad" class="text-sm text-destructive">
                  {erroresCampo.detalleAccesibilidad}
                </p>
              {:else}
                <p class="text-xs text-muted-foreground">Máximo 200 caracteres.</p>
              {/if}
            </div>
          {/if}
        </div>

        <Button type="submit" disabled={mutacion.isPending} aria-busy={mutacion.isPending}>
          {#if mutacion.isPending}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Guardando…
          {:else}
            <Save class="size-4" aria-hidden="true" />
            Guardar preferencias
          {/if}
        </Button>
      </form>
    {/if}
  </CardContent>
</Card>
