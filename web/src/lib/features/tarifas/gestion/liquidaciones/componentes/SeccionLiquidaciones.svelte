<script lang="ts">
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { codigoDeError } from '../../errores.js';
  import {
    diaDeFiltro,
    mensajeDiaInvalido,
    mensajeUuidInvalido,
    uuidDeFiltro
  } from '../../esquemas.js';
  import { usarMutacionCrearLiquidacion } from '../mutaciones.js';
  import type {
    EstadoLiquidacionFiltro,
    FiltrosLiquidaciones as FiltrosLiquidacionesTipo,
    LiquidacionEntrada
  } from '../tipos.js';
  import FiltrosLiquidaciones from './FiltrosLiquidaciones.svelte';
  import FormularioLiquidacion from './FormularioLiquidacion.svelte';
  import ListaLiquidaciones from './ListaLiquidaciones.svelte';

  type Props = {
    /** Sólo la pestaña activa consulta el backend. */
    habilitada: boolean;
  };

  let { habilitada }: Props = $props();

  let conductor = $state('');
  let estadoFiltro = $state<EstadoLiquidacionFiltro>('todos');
  let desdeTexto = $state('');
  let hastaTexto = $state('');

  const errorConductor = $derived(mensajeUuidInvalido(conductor));

  const desdeValido = $derived(diaDeFiltro(desdeTexto));
  const hastaValido = $derived(diaDeFiltro(hastaTexto));
  const rangoInvertido = $derived(Boolean(desdeValido && hastaValido && desdeValido > hastaValido));

  const errorDesde = $derived(
    mensajeDiaInvalido(desdeTexto) ??
      (rangoInvertido ? 'La fecha inicial no puede ser posterior a la final.' : undefined)
  );
  const errorHasta = $derived(
    mensajeDiaInvalido(hastaTexto) ??
      (rangoInvertido ? 'La fecha final no puede ser anterior a la inicial.' : undefined)
  );

  // Un UUID o un día incompletos o inválidos se omiten: nunca se consulta con ellos.
  const filtros = $derived<FiltrosLiquidacionesTipo>({
    conductorUsuarioId: uuidDeFiltro(conductor),
    estado: estadoFiltro === 'todos' ? undefined : estadoFiltro,
    desde: rangoInvertido ? undefined : desdeValido,
    hasta: rangoInvertido ? undefined : hastaValido
  });

  const creacion = usarMutacionCrearLiquidacion();

  // Una clave por intención: sobrevive a un fallo y se descarta al confirmar.
  let claveIdempotencia = $state('');
  let mensajeExito = $state('');

  function limpiarFiltros(): void {
    conductor = '';
    estadoFiltro = 'todos';
    desdeTexto = '';
    hastaTexto = '';
  }

  function crear(datos: LiquidacionEntrada): void {
    mensajeExito = '';
    if (!claveIdempotencia) {
      claveIdempotencia = crearClaveIdempotencia();
    }

    creacion.mutate(
      { datos, claveIdempotencia },
      {
        onSuccess: (resultado) => {
          claveIdempotencia = '';
          const cantidad = resultado.ordenes.length;
          const ordenes = cantidad === 1 ? '1 orden incluida' : `${cantidad} órdenes incluidas`;
          mensajeExito = resultado.creada
            ? `Liquidación creada con ${ordenes}.`
            : `Ya existía una liquidación para ese conductor y período; no se recalculó ni se incorporaron órdenes nuevas.`;
        },
        onError: (error) => {
          // Esta clave ya quedó asociada a otro cuerpo: conservarla repetiría el 409.
          if (codigoDeError(error) === 'CLAVE_IDEMPOTENCIA_REUTILIZADA') {
            claveIdempotencia = '';
          }
        }
      }
    );
  }
</script>

<div class="space-y-4">
  <FormularioLiquidacion enviando={creacion.isPending} error={creacion.error} onCrear={crear} />

  {#if mensajeExito}
    <p
      role="status"
      class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
    >
      {mensajeExito}
    </p>
  {/if}

  <FiltrosLiquidaciones
    bind:conductorUsuarioId={conductor}
    bind:estado={estadoFiltro}
    bind:desde={desdeTexto}
    bind:hasta={hastaTexto}
    {errorConductor}
    {errorDesde}
    {errorHasta}
    onLimpiar={limpiarFiltros}
  />

  <ListaLiquidaciones {filtros} {habilitada} />
</div>
