<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { createQuery } from '@tanstack/svelte-query';
  import { esErrorApi } from '$lib/api/errores.js';
  import { cerrarSesion, limpiarSesion, sesion } from '$lib/auth/sesion.svelte.js';
  import {
    esErrorNoAutenticado,
    evaluarAccesoApp,
    rutaLoginConDestino
  } from '$lib/auth/guardas.js';
  import { puedeAccederARuta } from '$lib/auth/rutas.js';
  import { opcionesIdentidad } from '$lib/features/identidad/queries.js';
  import AppShell from '$lib/components/layout/AppShell.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import LoadingState from '$lib/components/layout/LoadingState.svelte';

  let { children } = $props();

  let saliendo = $state(false);
  let redirigiendo = $state(false);

  const rutaActual = $derived(page.url.pathname + page.url.search);

  const consulta = createQuery(() => ({
    ...opcionesIdentidad(),
    enabled: sesion.estaAutenticado
  }));

  const usuario = $derived(consulta.data ?? null);
  const autorizado = $derived(usuario !== null && puedeAccederARuta(usuario.rol, rutaActual));

  async function redirigir(ruta: string): Promise<void> {
    if (redirigiendo) {
      return;
    }
    redirigiendo = true;
    await goto(ruta, { replaceState: true });
  }

  $effect(() => {
    if (!sesion.inicializada) {
      return;
    }

    if (!sesion.estaAutenticado) {
      const accion = evaluarAccesoApp({
        inicializada: true,
        autenticado: false,
        rol: null,
        rutaActual
      });
      if (accion.tipo === 'login') {
        void redirigir(accion.redirigir);
      }
      return;
    }

    if (consulta.isError && esErrorNoAutenticado(consulta.error)) {
      limpiarSesion();
      void redirigir(rutaLoginConDestino(rutaActual));
      return;
    }

    if (consulta.data) {
      const accion = evaluarAccesoApp({
        inicializada: true,
        autenticado: true,
        rol: consulta.data.rol,
        rutaActual
      });
      if (accion.tipo === 'redirigir') {
        void redirigir(accion.ruta);
      }
    }
  });

  async function salir(): Promise<void> {
    if (saliendo) {
      return;
    }
    saliendo = true;
    try {
      await cerrarSesion();
      await redirigir('/login');
    } finally {
      saliendo = false;
    }
  }

  function mensajeDeError(error: unknown): string {
    return esErrorApi(error) ? error.mensaje : 'Ocurrió un error inesperado.';
  }

  function detalleDeError(error: unknown): string | undefined {
    return esErrorApi(error) && error.requestId ? `Referencia: ${error.requestId}` : undefined;
  }
</script>

{#if !sesion.inicializada}
  <LoadingState mensaje="Restaurando sesión…" />
{:else if !sesion.estaAutenticado}
  <LoadingState mensaje="Redirigiendo al inicio de sesión…" />
{:else if consulta.isPending}
  <LoadingState
    mensaje="Verificando identidad…"
    descripcion="Estamos confirmando tu sesión con el servidor."
  />
{:else if consulta.isError}
  {#if esErrorNoAutenticado(consulta.error)}
    <LoadingState
      mensaje="Tu sesión venció"
      descripcion="Te estamos redirigiendo para que vuelvas a ingresar."
    />
  {:else}
    <ErrorState
      mensaje={mensajeDeError(consulta.error)}
      detalle={detalleDeError(consulta.error)}
      reintentando={consulta.isFetching}
      onReintentar={() => void consulta.refetch()}
    />
  {/if}
{:else if autorizado && usuario}
  <AppShell {usuario} cerrando={saliendo} onSalir={salir}>
    {@render children()}
  </AppShell>
{:else}
  <LoadingState
    mensaje="Redirigiendo…"
    descripcion={`Tu cuenta no tiene acceso a ${rutaActual}.`}
  />
{/if}
