<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CircleCheck, LoaderCircle } from '@lucide/svelte';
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
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esConductorNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { ETIQUETAS_OPERATIVO } from '../estado.js';
  import { erroresDeZod, esquemaPerfilConductor } from '../esquemas.js';
  import { usarMutacionPerfilConductor } from '../mutaciones.js';
  import { opcionesPerfilConductor } from '../queries.js';
  import EstadoHabilitacionBadge from './EstadoHabilitacionBadge.svelte';

  const consulta = createQuery(() => opcionesPerfilConductor());
  const mutacion = usarMutacionPerfilConductor();

  let telefono = $state('');
  let biografia = $state('');
  let erroresValidacion = $state<Record<string, string>>({});

  const esCreacion = $derived(consulta.isError && esConductorNoEncontrado(consulta.error));
  const perfil = $derived(consulta.data?.perfil ?? null);

  $effect(() => {
    if (perfil) {
      telefono = perfil.telefono ?? '';
      biografia = perfil.biografia ?? '';
    }
  });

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

    const validacion = esquemaPerfilConductor.safeParse({ telefono, biografia });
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
    <CardTitle class="text-lg">
      {esCreacion ? 'Crear perfil de conductor' : 'Perfil de conductor'}
    </CardTitle>
    <CardDescription>
      {esCreacion
        ? 'Completá tus datos para iniciar el proceso de habilitación.'
        : 'Tus datos de contacto e información profesional.'}
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-5">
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
      {#if perfil}
        <div class="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-muted-foreground">Habilitación:</span>
            <EstadoHabilitacionBadge estado={perfil.estadoHabilitacion} />
            <span class="text-muted-foreground">Estado operativo:</span>
            <span class="font-medium">{ETIQUETAS_OPERATIVO[perfil.estadoOperativo]}</span>
          </div>
          {#if perfil.estadoHabilitacion !== 'habilitado'}
            <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              Esperando habilitación administrativa.
              {#if perfil.motivoHabilitacion}
                Motivo: {perfil.motivoHabilitacion}.
              {:else}
                Un administrador debe revisar tu perfil.
              {/if}
            </p>
          {:else}
            <p class="flex items-center gap-2 text-emerald-800">
              <CircleCheck class="size-4" aria-hidden="true" />
              Perfil habilitado por administración.
            </p>
          {/if}
        </div>
      {/if}

      {#if errorGeneral}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorGeneral}
          {#if detalleDeError(mutacion.error)}
            <span class="mt-1 block text-xs text-destructive/80">
              {detalleDeError(mutacion.error)}
            </span>
          {/if}
        </p>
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

      <form class="space-y-5" onsubmit={enviar} novalidate>
        <div class="space-y-2">
          <Label for="conductor-telefono">Teléfono</Label>
          <Input
            id="conductor-telefono"
            type="tel"
            autocomplete="tel"
            maxlength={25}
            placeholder="+54 11 5555-1234"
            bind:value={telefono}
            disabled={mutacion.isPending}
            aria-invalid={Boolean(erroresCampo.telefono)}
            aria-describedby={erroresCampo.telefono ? 'error-conductor-telefono' : undefined}
          />
          {#if erroresCampo.telefono}
            <p id="error-conductor-telefono" class="text-sm text-destructive">
              {erroresCampo.telefono}
            </p>
          {:else}
            <p class="text-xs text-muted-foreground">Opcional, hasta 25 caracteres.</p>
          {/if}
        </div>

        <div class="space-y-2">
          <Label for="conductor-biografia">Biografía</Label>
          <Textarea
            id="conductor-biografia"
            maxlength={300}
            placeholder="Contá brevemente tu experiencia como conductor…"
            bind:value={biografia}
            disabled={mutacion.isPending}
            aria-invalid={Boolean(erroresCampo.biografia)}
            aria-describedby={erroresCampo.biografia ? 'error-conductor-biografia' : undefined}
          />
          {#if erroresCampo.biografia}
            <p id="error-conductor-biografia" class="text-sm text-destructive">
              {erroresCampo.biografia}
            </p>
          {:else}
            <p class="text-xs text-muted-foreground">Opcional, máximo 300 caracteres.</p>
          {/if}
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
