<script lang="ts">
  import { goto } from '$app/navigation';
  import { CheckCircle2, LogOut, Route } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { etiquetaRol } from '$lib/auth/guardas.js';
  import { cerrarSesion, sesion } from '$lib/auth/sesion.svelte.js';

  let cerrando = $state(false);

  const usuario = $derived(sesion.usuario);
  const rol = $derived(usuario ? etiquetaRol(usuario.rol) : '');

  $effect(() => {
    if (sesion.inicializada && !sesion.estaAutenticado) {
      void goto('/login', { replaceState: true });
    }
  });

  async function salir(): Promise<void> {
    cerrando = true;
    try {
      await cerrarSesion();
      await goto('/login', { replaceState: true });
    } finally {
      cerrando = false;
    }
  }
</script>

<svelte:head>
  <title>Inicio · TaxII</title>
</svelte:head>

<main class="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center px-4 py-10">
  {#if usuario}
    <div class="mb-8 flex items-center gap-3">
      <span
        class="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground"
      >
        <Route class="size-6" aria-hidden="true" />
      </span>
      <div>
        <p class="text-sm font-medium text-muted-foreground">TaxII</p>
        <h1 class="text-2xl font-semibold tracking-tight">Panel de inicio</h1>
      </div>
    </div>

    <Card>
      <CardHeader>
        <CardTitle>Hola, {usuario.nombre}</CardTitle>
        <CardDescription>
          Sesión iniciada como <span class="font-medium text-foreground">{rol}</span>
          ({usuario.rol}).
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-4">
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div class="rounded-lg border bg-muted/40 p-3">
            <dt class="text-muted-foreground">Email</dt>
            <dd class="truncate font-medium">{usuario.email}</dd>
          </div>
          <div class="rounded-lg border bg-muted/40 p-3">
            <dt class="text-muted-foreground">Estado de la cuenta</dt>
            <dd class="font-medium">{usuario.estado === 'activo' ? 'Activa' : 'Bloqueada'}</dd>
          </div>
        </dl>

        <div
          class="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          <CheckCircle2 class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-medium">Frontend F0 listo</p>
            <p class="text-emerald-800">
              Scaffold SPA, autenticación con refresco, cliente HTTP, SSE y TanStack Query
              configurados. Los tableros de pasajero y chofer llegan en la próxima fase.
            </p>
          </div>
        </div>
      </CardContent>
      <CardFooter class="justify-end border-t pt-6">
        <Button variant="outline" onclick={salir} disabled={cerrando} aria-busy={cerrando}>
          {#if cerrando}
            <span
              class="size-4 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-foreground"
              aria-hidden="true"
            ></span>
            Cerrando…
          {:else}
            <LogOut class="size-4" aria-hidden="true" />
            Cerrar sesión
          {/if}
        </Button>
      </CardFooter>
    </Card>
  {:else}
    <p role="status" class="text-center text-sm text-muted-foreground">
      Redirigiendo al inicio de sesión…
    </p>
  {/if}
</main>
