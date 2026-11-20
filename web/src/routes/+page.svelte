<script lang="ts">
  import { goto } from '$app/navigation';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import { rutaInicioPorRol } from '$lib/auth/rutas.js';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';

  let redirigiendo = $state(false);

  $effect(() => {
    if (redirigiendo || !sesion.inicializada) {
      return;
    }

    redirigiendo = true;

    if (!sesion.estaAutenticado) {
      void goto('/login', { replaceState: true });
      return;
    }

    const usuario = sesion.usuario;
    if (!usuario) {
      void goto('/login', { replaceState: true });
      return;
    }

    void goto(rutaInicioPorRol(usuario.rol), { replaceState: true });
  });
</script>

<svelte:head>
  <title>TaxII</title>
</svelte:head>

<LoadingState
  mensaje="Redirigiendo…"
  descripcion="Te estamos llevando al inicio que corresponde."
/>
