<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle } from '@lucide/svelte';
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
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { erroresDeZod, esquemaPerfil } from '../esquemas.js';
  import {
    detalleDeError,
    erroresCampoDe,
    esPerfilNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { usarMutacionPerfilCliente } from '../mutaciones.js';
  import { opcionesPerfilCliente } from '../queries.js';

  const consulta = createQuery(() => opcionesPerfilCliente());
  const mutacion = usarMutacionPerfilCliente();

  const hoy = new Date().toISOString().slice(0, 10);

  let telefono = $state('');
  let fechaNacimiento = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const esCreacion = $derived(consulta.isError && esPerfilNoEncontrado(consulta.error));
  const perfil = $derived(consulta.data?.perfil ?? null);

  $effect(() => {
    if (perfil) {
      telefono = perfil.telefono ?? '';
      fechaNacimiento = perfil.fechaNacimiento ?? '';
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

  async function enviar(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    erroresValidacion = {};
    mutacion.reset();

    const validacion = esquemaPerfil.safeParse({ telefono, fechaNacimiento });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    mutacion.mutate({
      datos: validacion.data,
      claveIdempotencia: crearClaveIdempotencia()
    });
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">{esCreacion ? 'Crear perfil' : 'Perfil'}</CardTitle>
    <CardDescription>
      {esCreacion
        ? 'Necesitamos tus datos básicos para habilitar direcciones y preferencias.'
        : 'Actualizá tu teléfono y fecha de nacimiento. Ambos campos son opcionales.'}
    </CardDescription>
  </CardHeader>

  <CardContent>
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando perfil…
      </p>
    {:else if consulta.isError && !esCreacion}
      <ErrorState
        mensaje={mensajeDeError(consulta.error)}
        detalle={detalleDeError(consulta.error)}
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
            Perfil guardado correctamente.
          </p>
        {/if}

        <div class="grid gap-5 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="telefono">Teléfono</Label>
            <Input
              id="telefono"
              name="telefono"
              type="tel"
              autocomplete="tel"
              placeholder="+54 11 5555-1234"
              maxlength={20}
              bind:value={telefono}
              disabled={mutacion.isPending}
              aria-invalid={Boolean(erroresCampo.telefono)}
              aria-describedby={erroresCampo.telefono ? 'error-telefono' : 'ayuda-telefono'}
            />
            {#if erroresCampo.telefono}
              <p id="error-telefono" class="text-sm text-destructive">{erroresCampo.telefono}</p>
            {:else}
              <p id="ayuda-telefono" class="text-xs text-muted-foreground">
                Opcional. Entre 6 y 20 caracteres con al menos 6 dígitos.
              </p>
            {/if}
          </div>

          <div class="space-y-2">
            <Label for="fechaNacimiento">Fecha de nacimiento</Label>
            <Input
              id="fechaNacimiento"
              name="fechaNacimiento"
              type="date"
              max={hoy}
              bind:value={fechaNacimiento}
              disabled={mutacion.isPending}
              aria-invalid={Boolean(erroresCampo.fechaNacimiento)}
              aria-describedby={erroresCampo.fechaNacimiento
                ? 'error-fechaNacimiento'
                : 'ayuda-fechaNacimiento'}
            />
            {#if erroresCampo.fechaNacimiento}
              <p id="error-fechaNacimiento" class="text-sm text-destructive">
                {erroresCampo.fechaNacimiento}
              </p>
            {:else}
              <p id="ayuda-fechaNacimiento" class="text-xs text-muted-foreground">
                Opcional. Formato YYYY-MM-DD; no puede ser futura.
              </p>
            {/if}
          </div>
        </div>

        <Button type="submit" disabled={mutacion.isPending} aria-busy={mutacion.isPending}>
          {#if mutacion.isPending}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Guardando…
          {:else}
            {esCreacion ? 'Crear perfil' : 'Guardar cambios'}
          {/if}
        </Button>
      </form>
    {/if}
  </CardContent>
</Card>
