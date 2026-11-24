<script lang="ts">
  import { goto } from '$app/navigation';
  import { z } from 'zod';
  import { Eye, EyeOff, Loader2, LogIn, Route, UserPlus } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import { esErrorApi } from '$lib/api/errores.js';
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
  import { Select } from '$lib/components/ui/select/index.js';
  import PanelPresentacion from '$lib/components/layout/PanelPresentacion.svelte';
  import { registrarUsuario } from '$lib/features/identidad/api.js';

  type RolRegistro = 'pasajero' | 'chofer';

  const esquema = z.object({
    nombre: z
      .string()
      .trim()
      .min(2, 'El nombre debe tener al menos 2 caracteres.')
      .max(100, 'El nombre no puede superar los 100 caracteres.'),
    email: z
      .string()
      .trim()
      .min(1, 'Ingresá tu email.')
      .max(254, 'El email es demasiado largo.')
      .email('Ingresá un email válido.'),
    contrasena: z
      .string()
      .min(8, 'La contraseña debe tener al menos 8 caracteres.')
      .max(72, 'La contraseña no puede superar los 72 caracteres.')
      .regex(/[a-z]/, 'La contraseña debe incluir al menos una letra minúscula.')
      .regex(/[A-Z]/, 'La contraseña debe incluir al menos una letra mayúscula.')
      .regex(/[0-9]/, 'La contraseña debe incluir al menos un número.'),
    rol: z.enum(['pasajero', 'chofer'], 'Elegí un rol válido.')
  });

  let nombre = $state('');
  let email = $state('');
  let contrasena = $state('');
  let rol = $state<RolRegistro>('pasajero');
  let erroresCampo = $state<Record<string, string>>({});
  let errorGeneral = $state('');
  let referenciaError = $state('');
  let cargando = $state(false);
  let mostrarContrasena = $state(false);
  let claveRegistro = $state<string | null>(null);

  const etiquetaVisibilidadContrasena = $derived(
    mostrarContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'
  );
  const ayudaRol = $derived(
    rol === 'chofer'
      ? 'Vas a poder cargar vehículo y documentación. Un administrador debe habilitarte antes de recibir viajes.'
      : 'Vas a poder pedir viajes y calificar a los choferes.'
  );

  async function enviar(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (cargando) {
      return;
    }

    erroresCampo = {};
    errorGeneral = '';
    referenciaError = '';

    const validacion = esquema.safeParse({ nombre, email, contrasena, rol });
    if (!validacion.success) {
      erroresCampo = erroresDeZod(validacion.error);
      return;
    }

    // La misma clave sobrevive a los intentos fallidos; sólo se descarta al crear la cuenta.
    const clave = claveRegistro ?? crearClaveIdempotencia();
    claveRegistro = clave;

    cargando = true;
    try {
      await registrarUsuario(validacion.data, clave);
      claveRegistro = null;
      await goto('/login?registro=ok', { replaceState: true });
    } catch (error) {
      if (esErrorApi(error)) {
        const porCampo = error.erroresDeCampo();
        erroresCampo = porCampo;

        if (error.codigo === 'EMAIL_YA_REGISTRADO') {
          erroresCampo = { ...porCampo, email: porCampo.email ?? error.mensaje };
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
  <title>Crear cuenta · TaxII</title>
</svelte:head>

<main class="grid min-h-dvh bg-background lg:grid-cols-2">
  <PanelPresentacion />

  <section
    class="flex items-center justify-center px-4 py-10 sm:px-6"
    aria-labelledby="titulo-registro"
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
        <CardTitle id="titulo-registro">Crear cuenta</CardTitle>
        <CardDescription>
          Registrate como pasajero o chofer para empezar a usar TaxII.
        </CardDescription>
      </CardHeader>

      <form
        onsubmit={enviar}
        novalidate
        aria-describedby={errorGeneral ? 'error-registro' : undefined}
      >
        <CardContent class="space-y-5">
          {#if errorGeneral}
            <div
              id="error-registro"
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
            <Label for="nombre">Nombre</Label>
            <Input
              id="nombre"
              name="nombre"
              type="text"
              autocomplete="name"
              placeholder="Ana Pérez"
              bind:value={nombre}
              disabled={cargando}
              aria-invalid={Boolean(erroresCampo.nombre)}
              aria-describedby={erroresCampo.nombre ? 'error-nombre' : undefined}
              required
            />
            {#if erroresCampo.nombre}
              <p id="error-nombre" class="text-sm text-destructive">{erroresCampo.nombre}</p>
            {/if}
          </div>

          <div class="space-y-2">
            <Label for="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autocomplete="email"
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
                autocomplete="new-password"
                placeholder="Mínimo 8 caracteres"
                class="pr-10"
                bind:value={contrasena}
                disabled={cargando}
                aria-invalid={Boolean(erroresCampo.contrasena)}
                aria-describedby={erroresCampo.contrasena ? 'error-contrasena' : 'ayuda-contrasena'}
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
            {:else}
              <p id="ayuda-contrasena" class="text-xs text-muted-foreground">
                Entre 8 y 72 caracteres, con mayúscula, minúscula y número.
              </p>
            {/if}
          </div>

          <div class="space-y-2">
            <Label for="rol">Rol</Label>
            <Select
              id="rol"
              name="rol"
              bind:value={rol}
              disabled={cargando}
              aria-invalid={Boolean(erroresCampo.rol)}
              aria-describedby={erroresCampo.rol ? 'error-rol' : 'ayuda-rol'}
            >
              <option value="pasajero">Pasajero</option>
              <option value="chofer">Chofer</option>
            </Select>
            {#if erroresCampo.rol}
              <p id="error-rol" class="text-sm text-destructive">{erroresCampo.rol}</p>
            {:else}
              <p id="ayuda-rol" class="text-xs text-muted-foreground">{ayudaRol}</p>
            {/if}
          </div>
        </CardContent>

        <CardFooter class="flex-col gap-3 pt-6">
          <Button type="submit" class="w-full" disabled={cargando} aria-busy={cargando}>
            {#if cargando}
              <Loader2 class="size-4 animate-spin" aria-hidden="true" />
              Creando cuenta…
            {:else}
              <UserPlus class="size-4" aria-hidden="true" />
              Crear cuenta
            {/if}
          </Button>
          <p class="text-sm text-muted-foreground">
            ¿Ya tenés cuenta?
            <a
              href="/login"
              class="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <LogIn class="size-3.5" aria-hidden="true" />
              Iniciar sesión
            </a>
          </p>
        </CardFooter>
      </form>
    </Card>
  </section>
</main>
