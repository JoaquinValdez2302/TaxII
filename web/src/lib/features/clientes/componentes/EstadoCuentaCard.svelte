<script lang="ts">
  import { CircleCheck, CircleX, ShieldCheck, UserRound } from '@lucide/svelte';
  import type { EstadoCuentaCliente } from '../tipos.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';

  type Props = {
    estado: EstadoCuentaCliente;
  };

  let { estado }: Props = $props();

  const bloqueado = $derived(estado.bloqueado || estado.estado === 'bloqueado');
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Estado de la cuenta</CardTitle>
    <CardDescription>Información proyectada desde Identidad.</CardDescription>
  </CardHeader>
  <CardContent class="space-y-4">
    <dl class="grid gap-3 text-sm sm:grid-cols-2">
      <div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
        <span
          class={bloqueado
            ? 'flex size-9 items-center justify-center rounded-full bg-destructive/10 text-destructive'
            : 'flex size-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700'}
          aria-hidden="true"
        >
          {#if bloqueado}
            <CircleX class="size-5" />
          {:else}
            <CircleCheck class="size-5" />
          {/if}
        </span>
        <div>
          <dt class="text-muted-foreground">Estado</dt>
          <dd class="font-medium">{bloqueado ? 'Bloqueada' : 'Activa'}</dd>
        </div>
      </div>

      <div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
        <span
          class="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground"
          aria-hidden="true"
        >
          {#if estado.perfilExiste}
            <ShieldCheck class="size-5" />
          {:else}
            <UserRound class="size-5" />
          {/if}
        </span>
        <div>
          <dt class="text-muted-foreground">Perfil de pasajero</dt>
          <dd class="font-medium">{estado.perfilExiste ? 'Creado' : 'Pendiente'}</dd>
        </div>
      </div>
    </dl>

    {#if bloqueado}
      <p
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        Tu cuenta está bloqueada. Contactá a un operador o administrador para revisar tu situación.
      </p>
    {:else if !estado.perfilExiste}
      <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Todavía no creaste tu perfil de pasajero. Completalo para poder usar direcciones y
        preferencias.
      </p>
    {/if}
  </CardContent>
</Card>
