<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CreditCard, LoaderCircle, Plus } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { MAXIMO_METODOS_PAGO } from '../../constantes.js';
  import {
    detalleDeError,
    erroresCampoDe,
    esMetodoPagoNoEncontrado,
    mensajeDeError
  } from '../../errores.js';
  import {
    usarMutacionActualizarMetodoPago,
    usarMutacionCrearMetodoPago,
    usarMutacionEliminarMetodoPago
  } from '../../mutaciones.js';
  import { opcionesMetodosPago } from '../../queries.js';
  import type { DatosRegistrarMetodoPago, MetodoPago } from '../../tipos.js';
  import FormularioMetodoPago from './FormularioMetodoPago.svelte';
  import TarjetaMetodoPago from './TarjetaMetodoPago.svelte';

  type Props = {
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { habilitada }: Props = $props();

  const consulta = createQuery(() => ({
    ...opcionesMetodosPago(),
    enabled: habilitada
  }));
  const crear = usarMutacionCrearMetodoPago();
  const actualizar = usarMutacionActualizarMetodoPago();
  const eliminar = usarMutacionEliminarMetodoPago();

  let mostrandoFormulario = $state(false);
  let claveCreacion = $state<string | null>(null);
  let mensajeExito = $state('');
  let metodoActualizando = $state<string | null>(null);
  let metodoEliminando = $state<string | null>(null);

  const metodos = $derived(consulta.data ?? []);
  const limiteAlcanzado = $derived(metodos.length >= MAXIMO_METODOS_PAGO);
  const ocupado = $derived(crear.isPending || actualizar.isPending || eliminar.isPending);

  const erroresCampo = $derived(
    mostrandoFormulario && crear.isError ? erroresCampoDe(crear.error) : {}
  );
  const errorFormulario = $derived(
    mostrandoFormulario && crear.isError && Object.keys(erroresCampo).length === 0
      ? mensajeDeError(crear.error)
      : ''
  );
  const errorLista = $derived.by(() => {
    if (mostrandoFormulario) {
      return '';
    }
    for (const error of [actualizar.error, eliminar.error]) {
      if (error) {
        return mensajeDeError(error);
      }
    }
    return '';
  });
  const detalleErrorLista = $derived.by(() => {
    for (const error of [actualizar.error, eliminar.error]) {
      if (error) {
        return detalleDeError(error);
      }
    }
    return undefined;
  });

  function abrirFormulario(): void {
    crear.reset();
    actualizar.reset();
    eliminar.reset();
    mensajeExito = '';
    claveCreacion = crearClaveIdempotencia();
    mostrandoFormulario = true;
  }

  function cerrarFormulario(): void {
    mostrandoFormulario = false;
    claveCreacion = null;
    crear.reset();
  }

  function guardar(datos: DatosRegistrarMetodoPago): void {
    // La misma clave sobrevive a un fallo de red: si el servidor ya registró el
    // método, el reintento devuelve ese resultado en vez de crear otro.
    const clave = claveCreacion ?? crearClaveIdempotencia();
    claveCreacion = clave;
    crear.mutate(
      { datos, claveIdempotencia: clave },
      {
        onSuccess: () => {
          cerrarFormulario();
          mensajeExito = 'Método de pago agregado.';
        }
      }
    );
  }

  function marcarPredeterminado(metodo: MetodoPago): void {
    actualizar.reset();
    eliminar.reset();
    mensajeExito = '';
    metodoActualizando = metodo.id;
    actualizar.mutate(
      { id: metodo.id, datos: { predeterminado: true } },
      {
        onSuccess: () => {
          mensajeExito = 'Método predeterminado actualizado.';
        },
        onError: (error) => {
          // El método pudo eliminarse en otra pestaña: refrescamos el listado.
          if (esMetodoPagoNoEncontrado(error)) {
            void consulta.refetch();
          }
        },
        onSettled: () => {
          metodoActualizando = null;
        }
      }
    );
  }

  function guardarAlias(metodo: MetodoPago, alias: string): void {
    actualizar.reset();
    eliminar.reset();
    mensajeExito = '';
    metodoActualizando = metodo.id;
    actualizar.mutate(
      { id: metodo.id, datos: { alias } },
      {
        onSuccess: () => {
          mensajeExito = 'Alias actualizado.';
        },
        onSettled: () => {
          metodoActualizando = null;
        }
      }
    );
  }

  function eliminarMetodo(metodo: MetodoPago): void {
    crear.reset();
    actualizar.reset();
    eliminar.reset();
    mensajeExito = '';
    metodoEliminando = metodo.id;
    eliminar.mutate(metodo.id, {
      onSuccess: () => {
        mensajeExito = 'Método de pago eliminado.';
      },
      onError: (error) => {
        if (esMetodoPagoNoEncontrado(error)) {
          void consulta.refetch();
        }
      },
      onSettled: () => {
        metodoEliminando = null;
      }
    });
  }
</script>

<Card>
  <CardHeader class="gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="space-y-1">
      <CardTitle class="text-lg">Métodos de pago</CardTitle>
      <CardDescription>
        Hasta {MAXIMO_METODOS_PAGO} métodos simulados. El predeterminado se usa cuando no elegís otro
        al pagar.
      </CardDescription>
    </div>
    <Button
      onclick={abrirFormulario}
      disabled={mostrandoFormulario || ocupado || limiteAlcanzado}
      aria-expanded={mostrandoFormulario}
    >
      <Plus class="size-4" aria-hidden="true" />
      Agregar método de pago
    </Button>
  </CardHeader>

  <CardContent class="space-y-4">
    {#if mensajeExito}
      <p
        role="status"
        class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
      >
        {mensajeExito}
      </p>
    {/if}

    {#if consulta.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando métodos de pago…
      </p>
    {:else if consulta.isError}
      <ErrorState
        titulo="No pudimos cargar tus métodos de pago"
        mensaje={mensajeDeError(consulta.error)}
        detalle={detalleDeError(consulta.error)}
        reintentando={consulta.isFetching}
        onReintentar={() => void consulta.refetch()}
      />
    {:else}
      {#if mostrandoFormulario}
        <FormularioMetodoPago
          guardando={crear.isPending}
          {erroresCampo}
          errorGeneral={errorFormulario}
          onGuardar={guardar}
          onCancelar={cerrarFormulario}
        />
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
        <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Alcanzaste el máximo de {MAXIMO_METODOS_PAGO} métodos de pago activos. Eliminá uno para agregar
          otro.
        </p>
      {/if}

      {#if metodos.length === 0}
        <EmptyState
          titulo="Todavía no tenés métodos de pago"
          descripcion="Agregá una tarjeta simulada para poder pagar tus viajes y cargos por cancelación."
          icono={CreditCard}
        >
          <Button variant="outline" onclick={abrirFormulario} disabled={ocupado}>
            <Plus class="size-4" aria-hidden="true" />
            Agregar el primero
          </Button>
        </EmptyState>
      {:else}
        <ul class="space-y-3" aria-label="Métodos de pago activos">
          {#each metodos as metodo (metodo.id)}
            <li>
              <TarjetaMetodoPago
                {metodo}
                {ocupado}
                guardandoAlias={actualizar.isPending && metodoActualizando === metodo.id}
                eliminando={eliminar.isPending && metodoEliminando === metodo.id}
                onPredeterminar={() => marcarPredeterminado(metodo)}
                onGuardarAlias={(alias) => guardarAlias(metodo, alias)}
                onEliminar={() => eliminarMetodo(metodo)}
              />
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </CardContent>
</Card>
