<script lang="ts">
  import { ChevronDown, LogOut, UserRound } from '@lucide/svelte';
  import type { Usuario } from '$lib/api/tipos.js';
  import { etiquetaRol } from '$lib/auth/guardas.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import RoleBadge from './RoleBadge.svelte';

  type Props = {
    usuario: Usuario;
    cerrando?: boolean;
    onSalir: () => void | Promise<void>;
  };

  let { usuario, cerrando = false, onSalir }: Props = $props();

  const iniciales = $derived(
    usuario.nombre
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte[0]?.toUpperCase() ?? '')
      .join('') || 'U'
  );
</script>

<details class="group relative">
  <summary
    class="flex cursor-pointer list-none items-center gap-3 rounded-lg border bg-background px-3 py-2 text-left shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden"
    aria-label={`Menú de ${usuario.nombre}, ${etiquetaRol(usuario.rol)}`}
  >
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
      aria-hidden="true"
    >
      {iniciales}
    </span>
    <span class="hidden min-w-0 sm:block">
      <span class="block max-w-40 truncate text-sm font-medium">{usuario.nombre}</span>
      <span class="block text-xs text-muted-foreground">{etiquetaRol(usuario.rol)}</span>
    </span>
    <ChevronDown
      class="size-4 text-muted-foreground transition-transform group-open:rotate-180"
      aria-hidden="true"
    />
  </summary>

  <div
    class="absolute right-0 z-50 mt-2 w-72 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg"
  >
    <div class="flex items-start gap-3">
      <span
        class="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
        aria-hidden="true"
      >
        <UserRound class="size-5" />
      </span>
      <div class="min-w-0">
        <p class="truncate font-semibold">{usuario.nombre}</p>
        <p class="truncate text-sm text-muted-foreground">{usuario.email}</p>
        <RoleBadge rol={usuario.rol} class="mt-2" />
      </div>
    </div>

    <Button
      variant="outline"
      class="mt-4 w-full justify-start"
      onclick={onSalir}
      disabled={cerrando}
      aria-busy={cerrando}
    >
      <LogOut class="size-4" aria-hidden="true" />
      {cerrando ? 'Cerrando sesión…' : 'Cerrar sesión'}
    </Button>
  </div>
</details>
