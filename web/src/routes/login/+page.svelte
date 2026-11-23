<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { z } from 'zod';
  import { CarFront, Eye, EyeOff, Loader2, LogIn, Route } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { esErrorApi } from '$lib/api/errores.js';
  import { iniciarSesion, sesion } from '$lib/auth/sesion.svelte.js';
  import { destinoPostLogin } from '$lib/auth/rutas.js';

  const esquema = z.object({
    email: z
      .string()
      .trim()
      .min(1, 'Ingresá tu email.')
      .max(254, 'El email es demasiado largo.')
      .email('Ingresá un email válido.'),
    contrasena: z
      .string()
      .min(1, 'Ingresá tu contraseña.')
      .max(200, 'La contraseña es demasiado larga.')
  });

  let email = $state('');
  let contrasena = $state('');
  let erroresCampo = $state<Record<string, string>>({});
  let errorGeneral = $state('');
  let referenciaError = $state('');
  let cargando = $state(false);
  let mostrarContrasena = $state(false);

  const etiquetaVisibilidadContrasena = $derived(
    mostrarContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'
  );

  onMount(() => {
    if (sesion.usuario) {
      void goto(destinoPostLogin(sesion.usuario.rol, page.url.searchParams.get('redirigir')), {
        replaceState: true
      });
    }
  });

  async function enviar(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (cargando) {
      return;
    }

    erroresCampo = {};
    errorGeneral = '';
    referenciaError = '';

    const validacion = esquema.safeParse({ email, contrasena });
    if (!validacion.success) {
      erroresCampo = erroresDeZod(validacion.error);
      return;
    }

    cargando = true;
    try {
      const usuario = await iniciarSesion(validacion.data);
      await goto(destinoPostLogin(usuario.rol, page.url.searchParams.get('redirigir')), {
        replaceState: true
      });
    } catch (error) {
      if (esErrorApi(error)) {
        const porCampo = error.erroresDeCampo();
        erroresCampo = porCampo;

        if (error.estado === 401) {
          errorGeneral = error.mensaje;
        } else if (error.estado === 429) {
          const espera = error.reintentarDespues;
          errorGeneral = espera ? `${error.mensaje} Reintentá en ${espera} s.` : error.mensaje;
        } else if (error.estado === 400 && Object.keys(porCampo).length > 0) {
          errorGeneral = '';
        } else {
          errorGeneral = error.mensaje;
        }

        if (error.requestId && errorGeneral) {
          referenciaError = `Referencia: ${error.requestId}`;
        }
      } else {
        errorGeneral = 'Ocurrió un error inesperado. Intentá de nuevo.';
      }
    } finally {
      cargando = false;
    }
  }

  function erroresDeZod(error: z.ZodError): Record<string, string> {
    const resultado: Record<string, string> = {};
    for (const problema of error.issues) {
      const campo = problema.path[0];
      if (typeof campo === 'string' && !resultado[campo]) {
        resultado[campo] = problema.message;
      }
    }
    return resultado;
  }
</script>

<svelte:head>
  <title>Iniciar sesión · TaxII</title>
</svelte:head>

<main class="grid min-h-dvh bg-background lg:grid-cols-2">
  <section
    class="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-slate-50 lg:flex"
    aria-label="Presentación de TaxII"
  >
    <div
      class="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(56,189,248,0.28),transparent_55%),radial-gradient(circle_at_bottom_right,rgba(99,102,241,0.28),transparent_50%)]"
    ></div>
    <div class="relative flex items-center gap-3">
      <span class="flex size-11 items-center justify-center rounded-xl bg-white/10 backdrop-blur">
        <Route class="size-6" aria-hidden="true" />
      </span>
      <span class="text-lg font-semibold tracking-tight">TaxII</span>
    </div>

    <div class="relative max-w-md space-y-4">
      <h1 class="text-4xl font-semibold leading-tight tracking-tight">
        Viajes compartidos, coordinados en tiempo real.
      </h1>
      <p class="text-slate-300">
        Pasajeros, choferes y operadores en una sola plataforma. Este cliente web se conecta a la
        API de TaxII y respeta los roles definidos por el servidor.
      </p>
    </div>

    <div class="relative flex items-center gap-3 text-sm text-slate-300">
      <CarFront class="size-5" aria-hidden="true" />
      <span>Programación IV · Frontend F0</span>
    </div>
  </section>

  <section
    class="flex items-center justify-center px-4 py-10 sm:px-6"
    aria-labelledby="titulo-login"
  >
    <Card class="w-full max-w-md">
      <CardHeader>
        <div class="mb-2 flex items-center gap-2 lg:hidden">
          <span
            class="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"
          >
            <Route class="size-5" aria-hidden="true" />
          </span>
          <span class="font-semibold">TaxII</span>
        </div>
        <CardTitle id="titulo-login">Iniciar sesión</CardTitle>
        <CardDescription>Ingresá con tu cuenta para continuar.</CardDescription>
      </CardHeader>

      <form
        onsubmit={enviar}
        novalidate
        aria-describedby={errorGeneral ? 'error-login' : undefined}
      >
        <CardContent class="space-y-5">
          {#if errorGeneral}
            <div
              id="error-login"
              role="alert"
              class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <p>{errorGeneral}</p>
              {#if referenciaError}
                <p class="mt-1 text-xs text-destructive/80">{referenciaError}</p>
              {/if}
            </div>
          {/if}

          <div class="space-y-2">
            <Label for="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autocomplete="username"
              inputmode="email"
              placeholder="pasajero@ejemplo.com"
              bind:value={email}
              disabled={cargando}
              aria-invalid={Boolean(erroresCampo.email)}
              aria-describedby={erroresCampo.email ? 'error-email' : undefined}
              required
            />
            {#if erroresCampo.email}
              <p id="error-email" class="text-sm text-destructive">{erroresCampo.email}</p>
            {/if}
          </div>

          <div class="space-y-2">
            <Label for="contrasena">Contraseña</Label>
            <div class="relative">
              <Input
                id="contrasena"
                name="contrasena"
                type={mostrarContrasena ? 'text' : 'password'}
                autocomplete="current-password"
                placeholder="Tu contraseña"
                class="pr-10"
                bind:value={contrasena}
                disabled={cargando}
                aria-invalid={Boolean(erroresCampo.contrasena)}
                aria-describedby={erroresCampo.contrasena ? 'error-contrasena' : undefined}
                required
              />
              <button
                type="button"
                class="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={etiquetaVisibilidadContrasena}
                title={etiquetaVisibilidadContrasena}
                aria-pressed={mostrarContrasena}
                aria-controls="contrasena"
                onclick={() => (mostrarContrasena = !mostrarContrasena)}
                disabled={cargando}
              >
                {#if mostrarContrasena}
                  <EyeOff class="size-4" aria-hidden="true" />
                {:else}
                  <Eye class="size-4" aria-hidden="true" />
                {/if}
              </button>
            </div>
            {#if erroresCampo.contrasena}
              <p id="error-contrasena" class="text-sm text-destructive">
                {erroresCampo.contrasena}
              </p>
            {/if}
          </div>
        </CardContent>

        <CardFooter class="pt-6">
          <Button type="submit" class="w-full" disabled={cargando} aria-busy={cargando}>
            {#if cargando}
              <Loader2 class="size-4 animate-spin" aria-hidden="true" />
              Ingresando…
            {:else}
              <LogIn class="size-4" aria-hidden="true" />
              Ingresar
            {/if}
          </Button>
        </CardFooter>
      </form>
    </Card>
  </section>
</main>
