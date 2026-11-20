<script lang="ts">
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import { CircleCheck, Clock, LoaderCircle, MapPin, Route, TriangleAlert } from '@lucide/svelte';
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
  import { esConductorNoEncontrado } from '$lib/features/conductores/errores.js';
  import {
    CLAVE_PERFIL_CONDUCTOR,
    opcionesPerfilConductor
  } from '$lib/features/conductores/queries.js';
  import { usarMutacionCrearViaje } from '$lib/features/viajes/mutaciones.js';
  import {
    detalleDeError,
    esConflictoDeOferta,
    mensajeDeError,
    mensajeDeOferta
  } from '../errores.js';
  import { usarMutacionResponderOferta } from '../mutaciones.js';
  import { CLAVE_OFERTAS_CONDUCTOR, opcionesOfertasConductor } from '../queries.js';
  import type { OfertaDespacho } from '../tipos.js';

  interface ViajePendiente {
    solicitudId: string;
    claveViaje: string;
  }

  type Props = {
    intervaloMs?: number;
  };

  let { intervaloMs = 2500 }: Props = $props();

  const ofertas = createQuery(() => ({
    ...opcionesOfertasConductor(),
    refetchInterval: intervaloMs
  }));
  const perfil = createQuery(() => opcionesPerfilConductor());
  const responder = usarMutacionResponderOferta();
  const crear = usarMutacionCrearViaje();
  const consultas = useQueryClient();

  let ahora = $state(Date.now());
  let aceptandoId = $state<string | null>(null);
  let rechazandoId = $state<string | null>(null);
  let creandoViaje = $state(false);
  let viajePendiente = $state<ViajePendiente | null>(null);
  let errorRespuesta = $state('');
  let errorViaje = $state('');
  let mensaje = $state('');

  $effect(() => {
    const temporizador = setInterval(() => {
      ahora = Date.now();
    }, 1000);
    return () => clearInterval(temporizador);
  });

  const lista = $derived(ofertas.data ?? []);
  const perfilData = $derived(perfil.data?.perfil ?? null);
  const perfilNoExiste = $derived(perfil.isError && esConductorNoEncontrado(perfil.error));
  const conectado = $derived(perfilData !== null && perfilData.estadoOperativo !== 'desconectado');
  const bloqueado = $derived(
    aceptandoId !== null || rechazandoId !== null || creandoViaje || viajePendiente !== null
  );

  function segundosRestantes(venceEn: string): number {
    const vence = new Date(venceEn).getTime();
    if (Number.isNaN(vence)) {
      return 0;
    }
    return Math.max(0, Math.ceil((vence - ahora) / 1000));
  }

  function formatearCuenta(segundos: number): string {
    const minutos = Math.floor(segundos / 60);
    const resto = segundos % 60;
    return `${minutos}:${String(resto).padStart(2, '0')}`;
  }

  function formatearHora(valor: string): string {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) {
      return valor;
    }
    return new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(fecha);
  }

  function formatearDistancia(metros: number): string {
    return metros >= 1000 ? `${(metros / 1000).toFixed(1)} km` : `${Math.round(metros)} m`;
  }

  function formatearDuracion(segundos: number): string {
    return segundos < 60 ? `${Math.round(segundos)} s` : `${Math.round(segundos / 60)} min`;
  }

  function estaVencida(oferta: OfertaDespacho): boolean {
    return segundosRestantes(oferta.venceEn) <= 0;
  }

  function quitarOferta(ofertaId: string): void {
    consultas.setQueryData<OfertaDespacho[]>(CLAVE_OFERTAS_CONDUCTOR, (actuales) =>
      (actuales ?? []).filter((oferta) => oferta.id !== ofertaId)
    );
  }

  async function abrirViaje(pendiente: ViajePendiente): Promise<void> {
    creandoViaje = true;
    errorViaje = '';
    try {
      const respuesta = await crear.mutateAsync({
        solicitudId: pendiente.solicitudId,
        claveIdempotencia: pendiente.claveViaje
      });
      mensaje = respuesta.reutilizado
        ? 'El viaje ya estaba abierto. Entrando a la pantalla del viaje…'
        : 'Viaje abierto. Entrando a la pantalla del viaje…';
      await goto(`/chofer/viaje/${encodeURIComponent(respuesta.viaje.id)}`);
      viajePendiente = null;
    } catch (error) {
      errorViaje = `${mensajeDeError(
        error
      )} La oferta ya fue aceptada y la solicitud quedó asignada. Reintentá abrir el viaje; no hace falta aceptar de nuevo.`;
    } finally {
      creandoViaje = false;
    }
  }

  async function aceptar(oferta: OfertaDespacho): Promise<void> {
    if (bloqueado || estaVencida(oferta)) {
      return;
    }
    errorRespuesta = '';
    errorViaje = '';
    mensaje = '';
    aceptandoId = oferta.id;

    try {
      const resultado = await responder.mutateAsync({
        ofertaId: oferta.id,
        decision: 'aceptada',
        claveIdempotencia: crearClaveIdempotencia()
      });

      if (!resultado.solicitud) {
        errorRespuesta =
          'El servidor aceptó la oferta pero no devolvió la solicitud asignada. Actualizá la lista de ofertas.';
        void ofertas.refetch();
        return;
      }

      quitarOferta(oferta.id);
      mensaje = 'Aceptaste la oferta. Abriendo el viaje…';
      void consultas.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });

      const pendiente: ViajePendiente = {
        solicitudId: resultado.solicitud.id,
        claveViaje: crearClaveIdempotencia()
      };
      viajePendiente = pendiente;
      await abrirViaje(pendiente);
    } catch (error) {
      errorRespuesta = mensajeDeOferta(error);
      if (esConflictoDeOferta(error)) {
        void ofertas.refetch();
      }
    } finally {
      aceptandoId = null;
    }
  }

  async function rechazar(oferta: OfertaDespacho): Promise<void> {
    if (bloqueado || estaVencida(oferta)) {
      return;
    }
    errorRespuesta = '';
    errorViaje = '';
    mensaje = '';
    rechazandoId = oferta.id;

    try {
      await responder.mutateAsync({
        ofertaId: oferta.id,
        decision: 'rechazada',
        claveIdempotencia: crearClaveIdempotencia()
      });
      quitarOferta(oferta.id);
      mensaje = 'Rechazaste la oferta. La búsqueda continúa para el pasajero.';
      await ofertas.refetch();
    } catch (error) {
      errorRespuesta = mensajeDeOferta(error);
      if (esConflictoDeOferta(error)) {
        void ofertas.refetch();
      }
    } finally {
      rechazandoId = null;
    }
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Ofertas de viaje</CardTitle>
    <CardDescription>
      Esta lista se actualiza automáticamente cada pocos segundos. Aceptá o rechazá antes de que
      venza la oferta.
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-4">
    <p class="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
      Al aceptar, se abre el viaje y se navega a la pantalla del viaje activo. La gestión del viaje
      (arribo, inicio con código y finalización) llega en F2-A2.
    </p>

    {#if perfilData && !conectado}
      <p
        role="status"
        class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        <TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Estás desconectado, así que no vas a recibir ofertas nuevas. Conectate desde el
          <a href="/chofer" class="underline underline-offset-2">panel del chofer</a>.
        </span>
      </p>
    {:else if perfilNoExiste}
      <p class="text-sm text-muted-foreground">
        Creá tu <a href="/chofer/perfil" class="underline underline-offset-2">
          perfil de conductor
        </a>
        para empezar a recibir ofertas.
      </p>
    {/if}

    {#if ofertas.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Buscando ofertas…
      </p>
    {:else if ofertas.isError}
      <ErrorState
        titulo="No pudimos cargar tus ofertas"
        mensaje={mensajeDeError(ofertas.error)}
        detalle={detalleDeError(ofertas.error)}
        reintentando={ofertas.isFetching}
        onReintentar={() => void ofertas.refetch()}
      />
    {:else if lista.length === 0}
      <EmptyState
        titulo="No tenés ofertas por ahora"
        descripcion={conectado
          ? 'Cuando un pasajero cercano pida un viaje y estés disponible, la oferta va a aparecer acá. La lista se actualiza sola.'
          : 'Conectate y ponete disponible para recibir ofertas de viaje.'}
        icono={MapPin}
      />
    {:else}
      <ul class="space-y-4" aria-label="Ofertas vigentes">
        {#each lista as oferta (oferta.id)}
          {@const restantes = segundosRestantes(oferta.venceEn)}
          {@const vencida = restantes <= 0}
          {@const aceptando = aceptandoId === oferta.id}
          {@const rechazando = rechazandoId === oferta.id}
          <li
            class={vencida
              ? 'rounded-xl border border-destructive/30 bg-destructive/5 p-4'
              : 'rounded-xl border p-4'}
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="flex items-center gap-2">
                <Route class="size-4 text-primary" aria-hidden="true" />
                <h3 class="font-semibold">Oferta de viaje</h3>
              </div>
              <span
                class={vencida
                  ? 'rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive'
                  : 'rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800'}
              >
                {vencida ? 'Vencida' : `Vence en ${formatearCuenta(restantes)}`}
              </span>
            </div>

            <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt class="text-muted-foreground">Distancia al pasajero</dt>
                <dd class="font-medium">{formatearDistancia(oferta.distanciaMetros)}</dd>
              </div>
              <div>
                <dt class="text-muted-foreground">Tiempo estimado de llegada</dt>
                <dd class="font-medium">{formatearDuracion(oferta.etaSegundos)}</dd>
              </div>
              <div>
                <dt class="text-muted-foreground">Vence</dt>
                <dd class="flex items-center gap-1 font-medium">
                  <Clock class="size-3.5" aria-hidden="true" />
                  <time datetime={oferta.venceEn}>{formatearHora(oferta.venceEn)}</time>
                </dd>
              </div>
            </dl>

            <div class="mt-4 flex flex-wrap items-center gap-2">
              <Button
                onclick={() => void aceptar(oferta)}
                disabled={bloqueado || vencida}
                aria-busy={aceptando}
              >
                {#if aceptando}
                  <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                  Aceptando…
                {:else}
                  Aceptar
                {/if}
              </Button>
              <Button
                variant="outline"
                onclick={() => void rechazar(oferta)}
                disabled={bloqueado || vencida}
                aria-busy={rechazando}
              >
                {#if rechazando}
                  <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                  Rechazando…
                {:else}
                  Rechazar
                {/if}
              </Button>
              {#if vencida}
                <span class="text-xs text-muted-foreground">
                  La oferta vencida se quita en la próxima actualización.
                </span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    {#if mensaje}
      <p
        role="status"
        class="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
      >
        <CircleCheck class="size-4" aria-hidden="true" />
        {mensaje}
      </p>
    {/if}

    {#if errorRespuesta}
      <p
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        {errorRespuesta}
      </p>
    {/if}

    {#if viajePendiente && errorViaje}
      <div
        role="alert"
        class="space-y-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-destructive"
      >
        <p>{errorViaje}</p>
        <Button
          variant="outline"
          onclick={() => {
            const pendiente = viajePendiente;
            if (pendiente) {
              void abrirViaje(pendiente);
            }
          }}
          disabled={creandoViaje}
          aria-busy={creandoViaje}
        >
          {#if creandoViaje}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Abriendo…
          {:else}
            Reintentar abrir el viaje
          {/if}
        </Button>
      </div>
    {/if}
  </CardContent>
</Card>
