<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { BadgeDollarSign } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import { detalleDeError, esTarifaNoDisponible, mensajeDeError } from '../errores.js';
  import { usarMutacionReemplazarParametros } from '../mutaciones.js';
  import { opcionesParametrosAdmin } from '../queries.js';
  import type { ParametrosTarifariosEntrada } from '../tipos.js';
  import FormularioParametros from './FormularioParametros.svelte';
  import TarjetaParametros from './TarjetaParametros.svelte';

  type Props = {
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { habilitada }: Props = $props();

  const consulta = createQuery(() => ({
    ...opcionesParametrosAdmin(),
    enabled: habilitada
  }));
  const reemplazo = usarMutacionReemplazarParametros();

  // Una clave por intención: sobrevive a un envío fallido y se descarta al confirmar.
  let claveIdempotencia = $state('');
  let mensajeExito = $state('');

  function guardar(datos: ParametrosTarifariosEntrada): void {
    if (!claveIdempotencia) {
      claveIdempotencia = crearClaveIdempotencia();
    }
    reemplazo.mutate(
      { datos, claveIdempotencia },
      {
        onSuccess: (parametros) => {
          claveIdempotencia = '';
          mensajeExito = `Versión ${parametros.version} creada.`;
        }
      }
    );
  }
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando parámetros…"
    descripcion="Estamos consultando la versión vigente de las tarifas."
  />
{:else if consulta.data}
  <div class="space-y-4">
    {#if mensajeExito}
      <p
        role="status"
        class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
      >
        {mensajeExito}
      </p>
    {/if}

    <TarjetaParametros parametros={consulta.data} />

    {#key consulta.data.version}
      <FormularioParametros
        parametros={consulta.data}
        guardando={reemplazo.isPending}
        error={reemplazo.error}
        onGuardar={guardar}
      />
    {/key}
  </div>
{:else if consulta.isError}
  {#if esTarifaNoDisponible(consulta.error)}
    <div class="space-y-4">
      <EmptyState
        titulo="No hay una versión vigente"
        descripcion="El servidor no tiene parámetros activos. Podés crear la primera versión con el formulario; hasta entonces las cotizaciones no están disponibles."
        icono={BadgeDollarSign}
      />

      <FormularioParametros
        parametros={null}
        guardando={reemplazo.isPending}
        error={reemplazo.error}
        onGuardar={guardar}
      />
    </div>
  {:else}
    <ErrorState
      titulo="No pudimos cargar los parámetros tarifarios"
      mensaje={mensajeDeError(consulta.error)}
      detalle={detalleDeError(consulta.error)}
      reintentando={consulta.isFetching}
      onReintentar={() => void consulta.refetch()}
    />
  {/if}
{/if}
