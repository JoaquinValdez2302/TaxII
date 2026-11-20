<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import { Card, CardContent } from '$lib/components/ui/card/index.js';
  import EstadoCuentaCard from '$lib/features/clientes/componentes/EstadoCuentaCard.svelte';
  import PerfilClienteSeccion from '$lib/features/clientes/componentes/PerfilClienteSeccion.svelte';
  import DireccionesSeccion from '$lib/features/clientes/componentes/DireccionesSeccion.svelte';
  import PreferenciasSeccion from '$lib/features/clientes/componentes/PreferenciasSeccion.svelte';
  import { detalleDeError, mensajeDeError } from '$lib/features/clientes/errores.js';
  import { opcionesEstadoCuentaCliente } from '$lib/features/clientes/queries.js';

  const estadoCuenta = createQuery(() => opcionesEstadoCuentaCliente());
</script>

<svelte:head>
  <title>Mi perfil · TaxII</title>
</svelte:head>

<div class="space-y-6">
  <PageHeader
    titulo="Mi perfil"
    descripcion="Administrá tus datos de pasajero, tus direcciones frecuentes y tus preferencias de viaje."
  />

  <nav aria-label="Secciones del perfil" class="flex flex-wrap gap-2">
    <a
      href="#perfil"
      class="inline-flex min-h-9 items-center rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Perfil
    </a>
    <a
      href="#direcciones"
      class="inline-flex min-h-9 items-center rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Direcciones
    </a>
    <a
      href="#preferencias"
      class="inline-flex min-h-9 items-center rounded-md border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Preferencias
    </a>
  </nav>

  {#if estadoCuenta.isPending}
    <Card>
      <CardContent class="py-4">
        <p role="status" class="text-sm text-muted-foreground">Cargando estado de la cuenta…</p>
      </CardContent>
    </Card>
  {:else if estadoCuenta.isError}
    <ErrorState
      titulo="No pudimos cargar el estado de tu cuenta"
      mensaje={mensajeDeError(estadoCuenta.error)}
      detalle={detalleDeError(estadoCuenta.error)}
      reintentando={estadoCuenta.isFetching}
      onReintentar={() => void estadoCuenta.refetch()}
    />
  {:else if estadoCuenta.data}
    <EstadoCuentaCard estado={estadoCuenta.data} />
  {/if}

  <section id="perfil" class="scroll-mt-24" aria-label="Perfil">
    <PerfilClienteSeccion />
  </section>

  <section id="direcciones" class="scroll-mt-24" aria-label="Direcciones">
    <DireccionesSeccion />
  </section>

  <section id="preferencias" class="scroll-mt-24" aria-label="Preferencias">
    <PreferenciasSeccion />
  </section>
</div>
