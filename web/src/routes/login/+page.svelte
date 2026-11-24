<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { z } from 'zod';
  import { CircleCheck, Eye, EyeOff, Loader2, LogIn, Route, X } from '@lucide/svelte';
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
  import PanelPresentacion from '$lib/components/layout/PanelPresentacion.svelte';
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
  let avisoRegistroDescartado = $state(false);

  const etiquetaVisibilidadContrasena = $derived(
    mostrarContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'
  );
  const mostrarAvisoRegistro = $derived(
    !avisoRegistroDescartado && page.url.searchParams.get('registro') === 'ok'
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
  <PanelPresentacion />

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
          {#if mostrarAvisoRegistro}
            <div
              role="status"
              class="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
            >
              <CircleCheck class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p class="flex-1">Tu cuenta fue creada. Ya podés iniciar sesión.</p>
              <button
                type="button"
                class="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-md text-emerald-900/70 transition-colors hover:bg-emerald-100 hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                aria-label="Cerrar aviso"
                onclick={() => (avisoRegistroDescartado = true)}
              >
                <X class="size-4" aria-hidden="true" />
              </button>
            </div>
          {/if}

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

        <CardFooter class="flex-col gap-3 pt-6">
          <Button type="submit" class="w-full" disabled={cargando} aria-busy={cargando}>
            {#if cargando}
              <Loader2 class="size-4 animate-spin" aria-hidden="true" />
              Ingresando…
            {:else}
              <LogIn class="size-4" aria-hidden="true" />
              Ingresar
            {/if}
          </Button>
          <p class="text-sm text-muted-foreground">
            ¿No tenés cuenta?
            <a
              href="/registro"
              class="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Crear cuenta
            </a>
          </p>
        </CardFooter>
      </form>
    </Card>
  </section>
</main>
