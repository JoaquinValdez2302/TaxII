<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import {
    CarFront,
    ClipboardList,
    Clock,
    FileText,
    MapPin,
    Route,
    Star,
    User
  } from '@lucide/svelte';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import RoleBadge from '$lib/components/layout/RoleBadge.svelte';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import DisponibilidadCard from '$lib/features/conductores/componentes/DisponibilidadCard.svelte';
  import EstadoHabilitacionBadge from '$lib/features/conductores/componentes/EstadoHabilitacionBadge.svelte';
  import {
    detalleDeError,
    esConductorNoEncontrado,
    mensajeDeError
  } from '$lib/features/conductores/errores.js';
  import { ETIQUETAS_OPERATIVO } from '$lib/features/conductores/estado.js';
  import { opcionesPerfilConductor } from '$lib/features/conductores/queries.js';
  import { ETIQUETAS_ESTADO_VIAJE } from '$lib/features/viajes/estado.js';
  import { opcionesViajeActivo } from '$lib/features/viajes/queries.js';

  const perfil = createQuery(() => opcionesPerfilConductor());
  const viajeActivo = createQuery(() => opcionesViajeActivo());
  const usuario = $derived(sesion.usuario);
  const perfilData = $derived(perfil.data?.perfil ?? null);
  const perfilNoExiste = $derived(perfil.isError && esConductorNoEncontrado(perfil.error));
  const viaje = $derived(viajeActivo.data ?? null);
</script>

<svelte:head>
  <title>Panel del chofer · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Panel del chofer"
    descripcion="Gestioná tu perfil, tus vehículos, tu documentación y tu disponibilidad."
  >
    {#if usuario}
      <RoleBadge rol={usuario.rol} />
    {/if}
  </PageHeader>

  {#if perfil.isPending}
    <LoadingState
      mensaje="Cargando tu perfil de conductor…"
      descripcion="Estamos consultando tu habilitación y disponibilidad."
    />
  {:else if perfilNoExiste}
    <Card>
      <CardHeader>
        <CardTitle class="text-lg">Completá tu perfil de conductor</CardTitle>
        <CardDescription>
          Necesitás crear tu perfil para cargar vehículos, documentos y ponerte disponible.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <User class="size-4" aria-hidden="true" />
          Crear perfil
        </a>
      </CardContent>
    </Card>
  {:else if perfil.isError}
    <ErrorState
      titulo="No pudimos cargar tu perfil de conductor"
      mensaje={mensajeDeError(perfil.error)}
      detalle={detalleDeError(perfil.error)}
      reintentando={perfil.isFetching}
      onReintentar={() => void perfil.refetch()}
    />
  {:else if perfilData}
    <Card>
      <CardHeader>
        <div class="flex flex-wrap items-center gap-2">
          <CardTitle class="text-lg">Estado del conductor</CardTitle>
          <EstadoHabilitacionBadge estado={perfilData.estadoHabilitacion} />
        </div>
        <CardDescription>
          Revisá si ya podés recibir ofertas o si falta una revisión administrativa.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-3 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-muted-foreground">Estado operativo:</span>
          <span class="font-medium">{ETIQUETAS_OPERATIVO[perfilData.estadoOperativo]}</span>
        </div>
        {#if perfilData.estadoHabilitacion !== 'habilitado'}
          <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
            Esperando habilitación administrativa.
            {#if perfilData.motivoHabilitacion}
              Motivo: {perfilData.motivoHabilitacion}.
            {:else}
              Un administrador debe revisar tu perfil y tus vehículos.
            {/if}
          </p>
        {:else}
          <p class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
            Perfil habilitado. Cargá tus documentos y vehículos aprobados para estar disponible.
          </p>
        {/if}
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Ver perfil y revisiones
        </a>
      </CardContent>
    </Card>

    <DisponibilidadCard />

    <Card>
      <CardHeader>
        <div class="flex flex-wrap items-center gap-2">
          <CardTitle class="text-lg">Viaje activo</CardTitle>
          {#if viaje}
            <span
              class="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800"
            >
              {ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
            </span>
          {/if}
        </div>
        <CardDescription>Consultamos tu viaje activo con el backend.</CardDescription>
      </CardHeader>
      <CardContent class="space-y-3 text-sm">
        {#if viajeActivo.isPending}
          <p role="status" class="text-muted-foreground">Consultando viaje activo…</p>
        {:else if viajeActivo.isError}
          <p class="text-muted-foreground">
            No pudimos consultar tu viaje activo.
            <button
              type="button"
              class="underline underline-offset-2"
              onclick={() => void viajeActivo.refetch()}
            >
              Reintentar
            </button>
          </p>
        {:else if viaje}
          <p class="text-muted-foreground">
            Tenés un viaje en estado <span class="font-medium">
              {ETIQUETAS_ESTADO_VIAJE[viaje.estado]}
            </span>. Mientras dure, tu estado operativo queda bloqueado.
          </p>
          <a
            href={`/chofer/viaje/${encodeURIComponent(viaje.id)}`}
            class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Route class="size-4" aria-hidden="true" />
            Abrir viaje activo
          </a>
        {:else}
          <p class="text-muted-foreground">No tenés un viaje activo en este momento.</p>
          <a
            href="/chofer/ofertas"
            class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <ClipboardList class="size-4" aria-hidden="true" />
            Ver ofertas de viaje
          </a>
        {/if}
      </CardContent>
    </Card>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <a
        href="/chofer/ofertas"
        class="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ClipboardList class="size-5 text-primary" aria-hidden="true" />
        <p class="mt-2 font-semibold">Ofertas</p>
        <p class="text-sm text-muted-foreground">Aceptá o rechazá viajes asignables.</p>
      </a>
      <a
        href="/chofer/ubicacion"
        class="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <MapPin class="size-5 text-primary" aria-hidden="true" />
        <p class="mt-2 font-semibold">Ubicación</p>
        <p class="text-sm text-muted-foreground">Reportá tu posición mientras estás conectado.</p>
      </a>
      <a
        href="/chofer/perfil"
        class="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <User class="size-5 text-primary" aria-hidden="true" />
        <p class="mt-2 font-semibold">Perfil</p>
        <p class="text-sm text-muted-foreground">Datos, habilitación y revisiones.</p>
      </a>
      <a
        href="/chofer/vehiculos"
        class="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <CarFront class="size-5 text-primary" aria-hidden="true" />
        <p class="mt-2 font-semibold">Vehículos</p>
        <p class="text-sm text-muted-foreground">Altas, edición y habilitación.</p>
      </a>
      <a
        href="/chofer/documentos"
        class="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <FileText class="size-5 text-primary" aria-hidden="true" />
        <p class="mt-2 font-semibold">Documentación</p>
        <p class="text-sm text-muted-foreground">Licencia, seguro y cédula.</p>
      </a>
    </div>
  {/if}

  <Card>
    <CardHeader>
      <CardTitle class="text-lg">Historial y calificaciones</CardTitle>
      <CardDescription>
        Consultá tus viajes anteriores y las calificaciones que registraste a pasajeros.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <div class="flex flex-wrap gap-2">
        <a
          href="/chofer/historial"
          class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Clock class="size-4" aria-hidden="true" />
          Ver historial de viajes
        </a>
        <a
          href="/chofer/calificaciones"
          class="inline-flex min-h-9 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Star class="size-4" aria-hidden="true" />
          Ver calificaciones
        </a>
      </div>
    </CardContent>
  </Card>
</div>
