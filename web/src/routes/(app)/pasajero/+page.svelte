<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CirclePlus, Route, Users } from '@lucide/svelte';
  import LandingRol from '$lib/components/layout/LandingRol.svelte';
  import { ETIQUETAS_ESTADO_VIAJE } from '$lib/features/viajes/eventos.js';
  import { opcionesViajeActivo } from '$lib/features/viajes/queries.js';

  const activo = createQuery(() => opcionesViajeActivo());
</script>

<LandingRol
  titulo="Inicio del pasajero"
  descripcion="Desde acá vas a poder pedir viajes, revisar tu historial y administrar tu perfil."
  proximos={[
    'Seguir el estado del viaje en tiempo real.',
    'Emitir el código de inicio y gestionar el viaje activo.',
    'Sumarte a un viaje compartido con el enlace que te comparta el pasajero principal.'
  ]}
>
  {#snippet acciones()}
    <a
      href="/pasajero/pedir"
      class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <CirclePlus class="size-4" aria-hidden="true" />
      Pedir viaje
    </a>
    <a
      href="/pasajero/compartidos"
      class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <Users class="size-4" aria-hidden="true" />
      Sumarme a un viaje
    </a>
  {/snippet}

  {#snippet contenido()}
    {#if activo.data}
      <a
        href={`/pasajero/viaje/${activo.data.id}`}
        class="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 shadow-sm transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"
          aria-hidden="true"
        >
          <Route class="size-5" />
        </span>
        <span class="min-w-0">
          <span class="block font-semibold">Tenés un viaje activo</span>
          <span class="block text-sm">
            Estado: {ETIQUETAS_ESTADO_VIAJE[activo.data.estado]}. Tocá para ver el detalle y las
            acciones del viaje.
          </span>
        </span>
      </a>
    {/if}
  {/snippet}
</LandingRol>
