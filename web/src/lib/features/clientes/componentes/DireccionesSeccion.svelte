<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { LoaderCircle, MapPin, Pencil, Plus, Star, Trash, X } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import { ETIQUETAS_TIPO_DIRECCION, MAXIMO_DIRECCIONES_CLIENTE } from '../constantes.js';
  import {
    detalleDeError,
    erroresCampoDe,
    esPerfilNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import {
    usarMutacionActualizarDireccion,
    usarMutacionCrearDireccion,
    usarMutacionEliminarDireccion
  } from '../mutaciones.js';
  import { opcionesDireccionesFrecuentes } from '../queries.js';
  import type { DatosDireccionCrear, DireccionFrecuente } from '../tipos.js';
  import FormularioDireccion from './FormularioDireccion.svelte';

  const consulta = createQuery(() => opcionesDireccionesFrecuentes());
  const crear = usarMutacionCrearDireccion();
  const actualizar = usarMutacionActualizarDireccion();
  const eliminar = usarMutacionEliminarDireccion();

  let modo = $state<'cerrado' | 'crear' | 'editar'>('cerrado');
  let direccionEnEdicion = $state<DireccionFrecuente | null>(null);
  let confirmandoId = $state<string | null>(null);
  let claveCreacion = $state<string | null>(null);

  const direcciones = $derived(consulta.data ?? []);
  const perfilNoExiste = $derived(consulta.isError && esPerfilNoEncontrado(consulta.error));
  const errorCarga = $derived(consulta.isError && !perfilNoExiste ? consulta.error : null);
  const limiteAlcanzado = $derived(direcciones.length >= MAXIMO_DIRECCIONES_CLIENTE);

  const mutacionFormulario = $derived(modo === 'editar' ? actualizar : crear);
  const guardandoFormulario = $derived(modo === 'editar' ? actualizar.isPending : crear.isPending);
  const ocupado = $derived(crear.isPending || actualizar.isPending || eliminar.isPending);

  const erroresCampo = $derived(
    modo !== 'cerrado' && mutacionFormulario.isError ? erroresCampoDe(mutacionFormulario.error) : {}
  );
  const errorFormulario = $derived(
    modo !== 'cerrado' && mutacionFormulario.isError && Object.keys(erroresCampo).length === 0
      ? mensajeDeError(mutacionFormulario.error)
      : ''
  );
  const errorLista = $derived.by(() => {
    if (modo !== 'cerrado') {
      return '';
    }
    for (const error of [crear.error, actualizar.error, eliminar.error]) {
      if (error) {
        return mensajeDeError(error);
      }
    }
    return '';
  });
  const detalleErrorLista = $derived.by(() => {
    for (const error of [crear.error, actualizar.error, eliminar.error]) {
      if (error) {
        return detalleDeError(error);
      }
    }
    return undefined;
  });

  function abrirCrear(): void {
    crear.reset();
    actualizar.reset();
    eliminar.reset();
    direccionEnEdicion = null;
    claveCreacion = crearClaveIdempotencia();
    modo = 'crear';
  }

  function abrirEditar(direccion: DireccionFrecuente): void {
    crear.reset();
    actualizar.reset();
    eliminar.reset();
    direccionEnEdicion = direccion;
    claveCreacion = null;
    modo = 'editar';
  }

  function cerrarFormulario(): void {
    modo = 'cerrado';
    direccionEnEdicion = null;
    claveCreacion = null;
  }

  function guardar(datos: DatosDireccionCrear): void {
    if (modo === 'editar' && direccionEnEdicion) {
      actualizar.mutate({ id: direccionEnEdicion.id, datos }, { onSuccess: cerrarFormulario });
      return;
    }

    // La misma clave sobrevive a un fallo de red: si el servidor ya creó la
    // dirección, el reintento devuelve ese resultado en vez de duplicarla.
    const clave = claveCreacion ?? crearClaveIdempotencia();
    claveCreacion = clave;
    crear.mutate({ datos, claveIdempotencia: clave }, { onSuccess: cerrarFormulario });
  }

  function alternarFavorita(direccion: DireccionFrecuente): void {
    actualizar.mutate({
      id: direccion.id,
      datos: { favorita: !direccion.favorita }
    });
  }

  function eliminarDireccion(direccionId: string): void {
    eliminar.mutate(direccionId, {
      onSuccess: () => {
        confirmandoId = null;
      }
    });
  }

  function coordenadas(direccion: DireccionFrecuente): string {
    if (direccion.latitud === null || direccion.longitud === null) {
      return 'Sin coordenadas';
    }
    return `${direccion.latitud}, ${direccion.longitud}`;
  }
</script>

<Card>
  <CardHeader class="gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="space-y-1">
      <CardTitle class="text-lg">Direcciones frecuentes</CardTitle>
      <CardDescription>
        Hasta {MAXIMO_DIRECCIONES_CLIENTE} direcciones. Podés marcar favoritas y editar sus datos.
      </CardDescription>
    </div>
    <Button
      onclick={abrirCrear}
      disabled={modo !== 'cerrado' || ocupado || limiteAlcanzado || perfilNoExiste}
    >
      <Plus class="size-4" aria-hidden="true" />
      Agregar dirección
    </Button>
  </CardHeader>

  <CardContent class="space-y-4">
    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando direcciones…
      </p>
    {:else if perfilNoExiste}
      <EmptyState
        titulo="Primero completá tu perfil"
        descripcion="Las direcciones frecuentes se habilitan cuando existe el perfil de pasajero."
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
      {#if modo !== 'cerrado'}
        {#key direccionEnEdicion?.id ?? 'nueva'}
          <FormularioDireccion
            direccion={direccionEnEdicion}
            guardando={guardandoFormulario}
            {erroresCampo}
            errorGeneral={errorFormulario}
            onGuardar={guardar}
            onCancelar={cerrarFormulario}
          />
        {/key}
      {/if}

      {#if errorLista}
        <p
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorLista}
          {#if detalleErrorLista}
            <span class="mt-1 block text-xs text-destructive/80">{detalleErrorLista}</span>
          {/if}
        </p>
      {/if}

      {#if limiteAlcanzado}
        <p class="text-sm text-amber-800">
          Alcanzaste el máximo de {MAXIMO_DIRECCIONES_CLIENTE} direcciones frecuentes. Eliminá una para
          agregar otra.
        </p>
      {/if}

      {#if direcciones.length === 0}
        <EmptyState
          titulo="Todavía no tenés direcciones"
          descripcion="Agregá tu casa, tu trabajo o cualquier lugar que uses seguido."
          icono={MapPin}
        >
          <Button variant="outline" onclick={abrirCrear} disabled={ocupado}>
            <Plus class="size-4" aria-hidden="true" />
            Agregar la primera
          </Button>
        </EmptyState>
      {:else}
        <ul class="space-y-3" aria-label="Lista de direcciones frecuentes">
          {#each direcciones as direccion (direccion.id)}
            <li class="rounded-lg border p-4">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="font-semibold">{direccion.etiqueta}</h3>
                    <span class="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {ETIQUETAS_TIPO_DIRECCION[direccion.tipo]}
                    </span>
                    {#if direccion.favorita}
                      <span
                        class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900"
                      >
                        Favorita
                      </span>
                    {/if}
                  </div>
                  <p class="text-sm text-muted-foreground">{direccion.direccion}</p>
                  <p class="text-xs text-muted-foreground">{coordenadas(direccion)}</p>
                </div>

                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="inline-flex size-9 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={direccion.favorita
                      ? `Quitar ${direccion.etiqueta} de favoritas`
                      : `Marcar ${direccion.etiqueta} como favorita`}
                    aria-pressed={direccion.favorita}
                    onclick={() => alternarFavorita(direccion)}
                    disabled={ocupado}
                  >
                    <Star
                      class={direccion.favorita ? 'size-4 fill-current text-amber-500' : 'size-4'}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    class="inline-flex size-9 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Editar ${direccion.etiqueta}`}
                    onclick={() => abrirEditar(direccion)}
                    disabled={ocupado || modo !== 'cerrado'}
                  >
                    <Pencil class="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex size-9 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Eliminar ${direccion.etiqueta}`}
                    onclick={() => (confirmandoId = direccion.id)}
                    disabled={ocupado || modo !== 'cerrado'}
                  >
                    <Trash class="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {#if confirmandoId === direccion.id}
                <div
                  class="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
                >
                  <p class="mr-auto">¿Eliminar «{direccion.etiqueta}»?</p>
                  <Button
                    variant="destructive"
                    size="sm"
                    onclick={() => eliminarDireccion(direccion.id)}
                    disabled={eliminar.isPending}
                    aria-busy={eliminar.isPending}
                  >
                    {eliminar.isPending ? 'Eliminando…' : 'Sí, eliminar'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onclick={() => (confirmandoId = null)}
                    disabled={eliminar.isPending}
                  >
                    <X class="size-4" aria-hidden="true" />
                    Cancelar
                  </Button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </CardContent>
</Card>
