<script lang="ts">
  import { CirclePlus } from '@lucide/svelte';
  import LandingRol from '$lib/components/layout/LandingRol.svelte';
</script>

<LandingRol
  titulo="Inicio del pasajero"
  descripcion="Desde acá vas a poder pedir viajes, revisar tu historial y administrar tu perfil."
  proximos={[
    'Seguir el estado del viaje en tiempo real.',
    'Emitir el código de inicio y gestionar el viaje activo.',
    'Sumarte a un viaje compartido cuando la interfaz esté disponible.'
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
  {/snippet}
</LandingRol>
