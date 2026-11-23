<script lang="ts">
  import { Eye, EyeOff, LoaderCircle, ShieldAlert, UserPlus } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Select } from '$lib/components/ui/select/index.js';
  import { OPCIONES_ROL_ALTA } from '$lib/features/admin/estado.js';
  import {
    codigoDeError,
    detalleDeError,
    erroresCampoDe,
    mensajeDeError,
    segundosDeEspera
  } from '$lib/features/admin/errores.js';
  import type { RolUsuario } from '$lib/features/admin/tipos.js';
  import {
    erroresDeZod,
    esquemaAltaUsuario,
    type DatosAltaUsuario
  } from '$lib/features/admin/validacion.js';

  type Props = {
    creando: boolean;
    error: unknown;
    onCrear: (datos: DatosAltaUsuario) => void;
    onCancelar: () => void;
  };

  let { creando, error, onCrear, onCancelar }: Props = $props();

  const ID_TITULO = 'titulo-formulario-alta-usuario';
  const ID_NOMBRE = 'alta-usuario-nombre';
  const ID_EMAIL = 'alta-usuario-email';
  const ID_CONTRASENA = 'alta-usuario-contrasena';
  const ID_AYUDA_NOMBRE = 'ayuda-alta-usuario-nombre';
  const ID_ERROR_NOMBRE = 'error-alta-usuario-nombre';
  const ID_AYUDA_EMAIL = 'ayuda-alta-usuario-email';
  const ID_ERROR_EMAIL = 'error-alta-usuario-email';
  const ID_AYUDA_CONTRASENA = 'ayuda-alta-usuario-contrasena';
  const ID_ERROR_CONTRASENA = 'error-alta-usuario-contrasena';

  let nombre = $state('');
  let email = $state('');
  let contrasena = $state('');
  let rol = $state<RolUsuario>('pasajero');
  let mostrarContrasena = $state(false);
  let erroresValidacion = $state<Record<string, string>>({});

  const erroresServidor = $derived(error ? erroresCampoDe(error) : {});
  const erroresCampo = $derived({ ...erroresServidor, ...erroresValidacion });
  const codigo = $derived(codigoDeError(error));
  const emailDuplicado = $derived(codigo === 'EMAIL_YA_REGISTRADO');
  const espera = $derived(segundosDeEspera(error));
  const detalle = $derived(detalleDeError(error));
  const errorGeneral = $derived(
    error && !emailDuplicado && Object.keys(erroresServidor).length === 0
      ? mensajeDeError(error)
      : ''
  );
  const etiquetaVisibilidadContrasena = $derived(
    mostrarContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'
  );
  const descripcionNombre = $derived(
    erroresCampo.nombre ? `${ID_AYUDA_NOMBRE} ${ID_ERROR_NOMBRE}` : ID_AYUDA_NOMBRE
  );
  const descripcionEmail = $derived(
    erroresCampo.email || emailDuplicado ? `${ID_AYUDA_EMAIL} ${ID_ERROR_EMAIL}` : ID_AYUDA_EMAIL
  );
  const descripcionContrasena = $derived(
    erroresCampo.contrasena ? `${ID_AYUDA_CONTRASENA} ${ID_ERROR_CONTRASENA}` : ID_AYUDA_CONTRASENA
  );

  // El formulario aparece debajo de los filtros: llevar el foco permite completarlo
  // con el teclado sin tabular por toda la pantalla.
  $effect(() => {
    document.getElementById(ID_NOMBRE)?.focus();
  });

  function enviar(evento: SubmitEvent): void {
    evento.preventDefault();
    if (creando) {
      return;
    }

    erroresValidacion = {};
    const validacion = esquemaAltaUsuario.safeParse({ nombre, email, contrasena, rol });
    if (!validacion.success) {
      erroresValidacion = erroresDeZod(validacion.error);
      return;
    }

    onCrear(validacion.data);
  }
</script>

<Card>
  <CardHeader>
    <CardTitle id={ID_TITULO} class="text-lg">Nueva cuenta</CardTitle>
    <CardDescription>
      Creá una cuenta con cualquiera de los cuatro roles. Es la única vía para dar de alta
      operadores y administradores; la cuenta nace activa y puede iniciar sesión de inmediato.
    </CardDescription>
  </CardHeader>

  <CardContent>
    <form class="space-y-4" aria-labelledby={ID_TITULO} onsubmit={enviar} novalidate>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <Label for={ID_NOMBRE}>Nombre</Label>
          <Input
            id={ID_NOMBRE}
            bind:value={nombre}
            class="mt-1"
            autocomplete="off"
            maxlength={100}
            disabled={creando}
            aria-invalid={Boolean(erroresCampo.nombre)}
            aria-describedby={descripcionNombre}
          />
          <p id={ID_AYUDA_NOMBRE} class="mt-1 text-xs text-muted-foreground">
            Entre 2 y 100 caracteres.
          </p>
          {#if erroresCampo.nombre}
            <p id={ID_ERROR_NOMBRE} class="mt-1 text-sm text-destructive">
              {erroresCampo.nombre}
            </p>
          {/if}
        </div>

        <div>
          <Label for={ID_EMAIL}>Email</Label>
          <Input
            id={ID_EMAIL}
            type="email"
            bind:value={email}
            class="mt-1"
            autocomplete="off"
            maxlength={254}
            disabled={creando}
            aria-invalid={Boolean(erroresCampo.email) || emailDuplicado}
            aria-describedby={descripcionEmail}
          />
          <p id={ID_AYUDA_EMAIL} class="mt-1 text-xs text-muted-foreground">
            Se usa para iniciar sesión; el servidor normaliza mayúsculas y espacios.
          </p>
          {#if erroresCampo.email}
            <p id={ID_ERROR_EMAIL} class="mt-1 text-sm text-destructive">
              {erroresCampo.email}
            </p>
          {:else if emailDuplicado}
            <p id={ID_ERROR_EMAIL} class="mt-1 text-sm text-destructive">
              Ya existe una cuenta con ese email.
            </p>
          {/if}
        </div>

        <div>
          <Label for={ID_CONTRASENA}>Contraseña</Label>
          <div class="relative mt-1">
            <Input
              id={ID_CONTRASENA}
              type={mostrarContrasena ? 'text' : 'password'}
              bind:value={contrasena}
              class="pr-10"
              autocomplete="new-password"
              maxlength={72}
              disabled={creando}
              aria-invalid={Boolean(erroresCampo.contrasena)}
              aria-describedby={descripcionContrasena}
            />
            <button
              type="button"
              class="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={etiquetaVisibilidadContrasena}
              title={etiquetaVisibilidadContrasena}
              aria-pressed={mostrarContrasena}
              aria-controls={ID_CONTRASENA}
              onclick={() => (mostrarContrasena = !mostrarContrasena)}
              disabled={creando}
            >
              {#if mostrarContrasena}
                <EyeOff class="size-4" aria-hidden="true" />
              {:else}
                <Eye class="size-4" aria-hidden="true" />
              {/if}
            </button>
          </div>
          <p id={ID_AYUDA_CONTRASENA} class="mt-1 text-xs text-muted-foreground">
            Entre 8 y 72 caracteres, con minúscula, mayúscula y número.
          </p>
          {#if erroresCampo.contrasena}
            <p id={ID_ERROR_CONTRASENA} class="mt-1 text-sm text-destructive">
              {erroresCampo.contrasena}
            </p>
          {/if}
        </div>

        <div>
          <Label for="alta-usuario-rol">Rol</Label>
          <Select id="alta-usuario-rol" bind:value={rol} class="mt-1" disabled={creando}>
            {#each OPCIONES_ROL_ALTA as opcion (opcion.valor)}
              <option value={opcion.valor}>{opcion.etiqueta}</option>
            {/each}
          </Select>
          <p class="mt-1 text-xs text-muted-foreground">
            Elegí «Pasajero» o «Chofer» para cuentas comunes; «Operador» y «Administrador» son roles
            internos.
          </p>
          {#if erroresCampo.rol}
            <p class="mt-1 text-sm text-destructive">{erroresCampo.rol}</p>
          {/if}
        </div>
      </div>

      {#if emailDuplicado}
        <div
          role="alert"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <p class="flex items-center gap-2 font-medium">
            <ShieldAlert class="size-4" aria-hidden="true" />
            Ese email ya está registrado
          </p>
          <p class="mt-1">{mensajeDeError(error)}</p>
          <p class="mt-1 text-xs text-amber-900/80">
            Probá con otro email o buscá la cuenta existente en el listado para bloquearla o
            reactivarla.
          </p>
          {#if codigo}
            <p class="mt-1 font-mono text-xs">{codigo}</p>
          {/if}
        </div>
      {:else if errorGeneral}
        <div
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <p>
            {errorGeneral}{espera ? ` Reintentá en ${espera} s.` : ''}
          </p>
          {#if detalle}
            <p class="mt-1 text-xs text-destructive/80">{detalle}</p>
          {/if}
        </div>
      {/if}

      <div class="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={creando} aria-busy={creando}>
          {#if creando}
            <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
            Creando…
          {:else}
            <UserPlus class="size-4" aria-hidden="true" />
            Crear cuenta
          {/if}
        </Button>
        <Button type="button" variant="outline" onclick={onCancelar} disabled={creando}>
          Cancelar
        </Button>
        <span class="text-xs text-muted-foreground">
          Se enviará un identificador de idempotencia para no duplicar la cuenta si el envío se
          reintenta.
        </span>
      </div>
    </form>
  </CardContent>
</Card>
