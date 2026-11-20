<script lang="ts">
  import type { Snippet } from 'svelte';
  import { CheckCircle2 } from '@lucide/svelte';
  import { sesion } from '$lib/auth/sesion.svelte.js';
  import { etiquetaRol } from '$lib/auth/guardas.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import PageHeader from './PageHeader.svelte';
  import RoleBadge from './RoleBadge.svelte';

  type Props = {
    titulo: string;
    descripcion: string;
    proximos: string[];
    acciones?: Snippet;
    contenido?: Snippet;
  };

  let { titulo, descripcion, proximos, acciones, contenido }: Props = $props();

  const usuario = $derived(sesion.usuario);
</script>

<svelte:head>
  <title>{titulo} · TaxII</title>
</svelte:head>

{#if usuario}
  <div class="space-y-6">
    <PageHeader {titulo} {descripcion}>
      {@render acciones?.()}
      <RoleBadge rol={usuario.rol} />
    </PageHeader>

    {@render contenido?.()}

    <Card>
      <CardHeader>
        <CardTitle class="text-xl">Hola, {usuario.nombre}</CardTitle>
        <CardDescription>
          Ingresaste como <span class="font-medium text-foreground">
            {etiquetaRol(usuario.rol)}
          </span>. Esta es tu página de inicio.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-5">
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div class="rounded-lg border bg-muted/40 p-3">
            <dt class="text-muted-foreground">Email</dt>
            <dd class="truncate font-medium">{usuario.email}</dd>
          </div>
          <div class="rounded-lg border bg-muted/40 p-3">
            <dt class="text-muted-foreground">Estado de la cuenta</dt>
            <dd class="flex items-center gap-2 font-medium">
              <span
                class="size-2 rounded-full {usuario.estado === 'activo'
                  ? 'bg-emerald-500'
                  : 'bg-destructive'}"
                aria-hidden="true"
              ></span>
              {usuario.estado === 'activo' ? 'Activa' : 'Bloqueada'}
            </dd>
          </div>
        </dl>

        <section aria-labelledby="que-sigue" class="rounded-lg border p-4">
          <h2 id="que-sigue" class="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 class="size-4 text-primary" aria-hidden="true" />
            Qué sigue
          </h2>
          <ul class="mt-3 space-y-2 text-sm text-muted-foreground">
            {#each proximos as paso (paso)}
              <li class="flex items-start gap-2">
                <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true"
                ></span>
                <span>{paso}</span>
              </li>
            {/each}
          </ul>
        </section>
      </CardContent>
    </Card>
  </div>
{:else}
  <p role="status" class="text-center text-sm text-muted-foreground">Cargando tu perfil…</p>
{/if}
