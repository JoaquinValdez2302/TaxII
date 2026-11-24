<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { ArrowLeft, Wallet } from '@lucide/svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { cn } from '$lib/utils.js';
  import { formatearFecha, formatearImporte, formatearPeriodo, idCorto } from '../../formato.js';
  import {
    detalleDeError,
    esLiquidacionAjena,
    esLiquidacionNoEncontrada,
    mensajeDeError,
    tituloDeErrorDeLiquidacion
  } from '../errores.js';
  import { CLASES_ESTADO_LIQUIDACION, ETIQUETAS_ESTADO_LIQUIDACION } from '../estado.js';
  import { opcionesLiquidacion } from '../queries.js';
  import LineasLiquidacion from './LineasLiquidacion.svelte';

  type Props = {
    liquidacionId: string;
  };

  let { liquidacionId }: Props = $props();

  const consulta = createQuery(() => ({
    ...opcionesLiquidacion(liquidacionId),
    enabled: Boolean(liquidacionId)
  }));

  const liquidacion = $derived(consulta.data?.liquidacion ?? null);
  const corto = $derived(idCorto(liquidacionId));
  const periodo = $derived(
    liquidacion ? formatearPeriodo(liquidacion.desde, liquidacion.hasta) : ''
  );
  const bruto = $derived(
    liquidacion ? formatearImporte(liquidacion.totalBruto, liquidacion.moneda) : ''
  );
  const comision = $derived(
    liquidacion ? formatearImporte(liquidacion.comision, liquidacion.moneda) : ''
  );
  const neto = $derived(
    liquidacion ? formatearImporte(liquidacion.totalNeto, liquidacion.moneda) : ''
  );
  const cantidad = $derived(
    liquidacion
      ? liquidacion.cantidadOrdenes === 1
        ? '1 orden incluida'
        : `${liquidacion.cantidadOrdenes} órdenes incluidas`
      : ''
  );

  // Un 404 o un 403 LIQUIDACION_AJENA no cambian por reintentar.
  const errorDefinitivo = $derived(
    esLiquidacionNoEncontrada(consulta.error) || esLiquidacionAjena(consulta.error)
  );
</script>

{#if consulta.isPending}
  <LoadingState
    mensaje="Cargando liquidación…"
    descripcion="Estamos recuperando el período, los importes y sus órdenes."
  />
{:else if consulta.isError && !liquidacion}
  <div class="space-y-4">
    <ErrorState
      titulo={tituloDeErrorDeLiquidacion(consulta.error)}
      mensaje={mensajeDeError(consulta.error)}
      detalle={detalleDeError(consulta.error)}
      reintentando={consulta.isFetching}
      onReintentar={errorDefinitivo ? undefined : () => void consulta.refetch()}
    />
    <a
      href="/chofer/liquidaciones"
      class="inline-flex min-h-10 items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      Volver a mis liquidaciones
    </a>
  </div>
{:else if liquidacion}
  <div class="space-y-6">
    <PageHeader titulo={`Liquidación #${corto}`} descripcion={`Período ${periodo} · ${cantidad}`}>
      <a
        href="/chofer/liquidaciones"
        class="inline-flex min-h-10 items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowLeft class="size-4" aria-hidden="true" />
        Volver a mis liquidaciones
      </a>
    </PageHeader>

    <Card>
      <CardHeader>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle class="text-lg">Resumen</CardTitle>
          <span
            class={cn(
              'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
              CLASES_ESTADO_LIQUIDACION[liquidacion.estado]
            )}
          >
            {ETIQUETAS_ESTADO_LIQUIDACION[liquidacion.estado]}
          </span>
        </div>
        <CardDescription>Período {periodo}</CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-muted-foreground">Bruto liquidado</dt>
            <dd class="font-medium">{bruto}</dd>
          </div>

          <div>
            <dt class="text-muted-foreground">Comisión de la plataforma</dt>
            <dd class="font-medium">{comision}</dd>
          </div>

          <div>
            <dt class="text-muted-foreground">Neto para el conductor</dt>
            <dd class="font-medium">{neto}</dd>
          </div>

          <div>
            <dt class="text-muted-foreground">Órdenes incluidas</dt>
            <dd class="font-medium">{liquidacion.cantidadOrdenes}</dd>
          </div>

          <div class="sm:col-span-2">
            <dt class="text-muted-foreground">Referencia simulada</dt>
            <dd class="font-mono text-xs break-all">
              {liquidacion.referencia ?? 'Se asigna al confirmar el pago.'}
            </dd>
          </div>

          <div>
            <dt class="text-muted-foreground">Creada</dt>
            <dd class="font-medium">
              <time datetime={liquidacion.creadoEn}>{formatearFecha(liquidacion.creadoEn)}</time>
            </dd>
          </div>

          <div>
            <dt class="text-muted-foreground">Actualizada</dt>
            <dd class="font-medium">
              <time datetime={liquidacion.actualizadoEn}>
                {formatearFecha(liquidacion.actualizadoEn)}
              </time>
            </dd>
          </div>

          {#if liquidacion.liquidadaEn}
            <div>
              <dt class="text-muted-foreground">Liquidada</dt>
              <dd class="font-medium">
                <time datetime={liquidacion.liquidadaEn}>
                  {formatearFecha(liquidacion.liquidadaEn)}
                </time>
              </dd>
            </div>
          {/if}
        </dl>

        <p class="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
          <Wallet class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Pago simulado; no hay transferencia real.
        </p>
      </CardContent>
    </Card>

    <section class="space-y-3" aria-labelledby="ordenes-incluidas">
      <div class="space-y-1">
        <h2 id="ordenes-incluidas" class="text-base font-semibold">Órdenes incluidas</h2>
        <p class="text-sm text-muted-foreground">
          Cada línea muestra el bruto de la orden, la comisión de la plataforma y tu neto.
        </p>
      </div>
      <LineasLiquidacion liquidacionId={liquidacion.id} />
    </section>
  </div>
{/if}
