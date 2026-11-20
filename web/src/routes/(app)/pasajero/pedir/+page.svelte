<script lang="ts">
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { LoaderCircle } from '@lucide/svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import EsperaAsignacion from '$lib/features/despacho/componentes/EsperaAsignacion.svelte';
  import SolicitudForm from '$lib/features/despacho/componentes/SolicitudForm.svelte';
  import { detalleDeError, mensajeDeError } from '$lib/features/despacho/errores.js';
  import { CLAVE_SOLICITUDES, opcionesMisSolicitudes } from '$lib/features/despacho/queries.js';
  import type { RespuestaSolicitud } from '$lib/features/despacho/tipos.js';

  const consultas = useQueryClient();
  const solicitudes = createQuery(() => opcionesMisSolicitudes());

  let solicitudCreadaId = $state<string | null>(null);
  let ofertasIniciales = $state<number | null>(null);

  const activaDelServidor = $derived(
    solicitudes.data?.find(
      (solicitud) => solicitud.estado === 'buscando' || solicitud.estado === 'asignada'
    ) ?? null
  );
  const solicitudActivaId = $derived(solicitudCreadaId ?? activaDelServidor?.id ?? null);

  function alCrearSolicitud(respuesta: RespuestaSolicitud): void {
    solicitudCreadaId = respuesta.solicitud.id;
    ofertasIniciales = respuesta.ofertasEmitidas;
    void consultas.invalidateQueries({ queryKey: CLAVE_SOLICITUDES });
  }

  function reiniciar(): void {
    solicitudCreadaId = null;
    ofertasIniciales = null;
    void consultas.invalidateQueries({ queryKey: CLAVE_SOLICITUDES });
  }
</script>

<svelte:head>
  <title>Pedir viaje · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo={solicitudActivaId ? 'Solicitud de viaje' : 'Pedir un viaje'}
    descripcion={solicitudActivaId
      ? 'Revisá el estado de tu solicitud. Mientras busca conductor, esta pantalla se actualiza automáticamente.'
      : 'Elegí origen y destino, revisá la estimación y confirmá tu pedido.'}
  />

  {#if solicitudActivaId}
    <EsperaAsignacion solicitudId={solicitudActivaId} {ofertasIniciales} onReiniciar={reiniciar} />
  {:else if solicitudes.isPending}
    <LoadingState
      mensaje="Preparando tu pedido…"
      descripcion="Estamos revisando si ya tenés una solicitud activa."
    />
  {:else if solicitudes.isError}
    <ErrorState
      titulo="No pudimos consultar tus solicitudes"
      mensaje={mensajeDeError(solicitudes.error)}
      detalle={detalleDeError(solicitudes.error)}
      reintentando={solicitudes.isFetching}
      onReintentar={() => void solicitudes.refetch()}
    />
  {:else}
    <SolicitudForm onCreada={alCrearSolicitud} />
  {/if}

  {#if solicitudes.isFetching && !solicitudes.isPending && !solicitudActivaId}
    <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      Actualizando solicitudes…
    </p>
  {/if}
</div>
