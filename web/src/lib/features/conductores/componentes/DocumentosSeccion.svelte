<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CarFront, FileText, LoaderCircle } from '@lucide/svelte';
  import { crearClaveIdempotencia } from '$lib/api/idempotencia.js';
  import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
  } from '$lib/components/ui/card/index.js';
  import EmptyState from '$lib/components/layout/EmptyState.svelte';
  import ErrorState from '$lib/components/layout/ErrorState.svelte';
  import {
    detalleDeError,
    erroresCampoDe,
    esConductorNoEncontrado,
    mensajeDeError
  } from '../errores.js';
  import { documentoDe } from '../estado.js';
  import { usarMutacionDocumentoVehiculo, usarMutacionLicencia } from '../mutaciones.js';
  import { opcionesDocumentosConductor, opcionesVehiculosConductor } from '../queries.js';
  import type { DatosDocumentoConductor, TipoDocumentoVehiculo } from '../tipos.js';
  import DocumentoFormulario from './DocumentoFormulario.svelte';

  const documentos = createQuery(() => opcionesDocumentosConductor());
  const vehiculos = createQuery(() => opcionesVehiculosConductor());
  const licencia = usarMutacionLicencia();
  const documentoVehiculo = usarMutacionDocumentoVehiculo();

  let objetivoVehiculo = $state<{
    vehiculoId: string;
    tipo: TipoDocumentoVehiculo;
  } | null>(null);

  const TIPOS_DOCUMENTO_VEHICULO: TipoDocumentoVehiculo[] = ['seguro', 'cedula'];

  const perfilNoExiste = $derived(
    documentos.isError &&
      esConductorNoEncontrado(documentos.error) &&
      vehiculos.isError &&
      esConductorNoEncontrado(vehiculos.error)
  );
  const errorCarga = $derived(
    (documentos.isError && !perfilNoExiste) || (vehiculos.isError && !perfilNoExiste)
      ? (documentos.error ?? vehiculos.error)
      : null
  );

  const listaDocumentos = $derived(documentos.data ?? []);
  const listaVehiculos = $derived(vehiculos.data ?? []);
  const licenciaActual = $derived(documentoDe(listaDocumentos, 'licencia', null));

  const erroresLicencia = $derived(licencia.isError ? erroresCampoDe(licencia.error) : {});
  const errorGeneralLicencia = $derived(
    licencia.isError && Object.keys(erroresLicencia).length === 0
      ? mensajeDeError(licencia.error)
      : ''
  );

  function guardarLicencia(datos: DatosDocumentoConductor): void {
    licencia.reset();
    licencia.mutate({
      datos,
      claveIdempotencia: crearClaveIdempotencia()
    });
  }

  function guardarDocumentoVehiculo(
    vehiculoId: string,
    tipo: TipoDocumentoVehiculo,
    datos: DatosDocumentoConductor
  ): void {
    documentoVehiculo.reset();
    objetivoVehiculo = { vehiculoId, tipo };
    documentoVehiculo.mutate({
      vehiculoId,
      tipo,
      datos,
      claveIdempotencia: crearClaveIdempotencia()
    });
  }

  function erroresDeVehiculo(
    vehiculoId: string,
    tipo: TipoDocumentoVehiculo
  ): Record<string, string> {
    return documentoVehiculo.isError &&
      objetivoVehiculo?.vehiculoId === vehiculoId &&
      objetivoVehiculo.tipo === tipo
      ? erroresCampoDe(documentoVehiculo.error)
      : {};
  }

  function errorGeneralDeVehiculo(vehiculoId: string, tipo: TipoDocumentoVehiculo): string {
    if (
      !documentoVehiculo.isError ||
      objetivoVehiculo?.vehiculoId !== vehiculoId ||
      objetivoVehiculo.tipo !== tipo
    ) {
      return '';
    }
    return Object.keys(erroresCampoDe(documentoVehiculo.error)).length === 0
      ? mensajeDeError(documentoVehiculo.error)
      : '';
  }

  function guardandoVehiculo(vehiculoId: string, tipo: TipoDocumentoVehiculo): boolean {
    return (
      documentoVehiculo.isPending &&
      objetivoVehiculo?.vehiculoId === vehiculoId &&
      objetivoVehiculo.tipo === tipo
    );
  }
</script>

<Card>
  <CardHeader>
    <CardTitle class="text-lg">Documentación</CardTitle>
    <CardDescription>
      La licencia es personal; el seguro y la cédula pertenecen a cada vehículo. Las fechas vencidas
      bloquean la disponibilidad y la habilitación.
    </CardDescription>
  </CardHeader>

  <CardContent class="space-y-6">
    {#if documentos.isPending || vehiculos.isPending}
      <p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        Cargando documentación…
      </p>
    {:else if perfilNoExiste}
      <EmptyState
        titulo="Primero creá tu perfil de conductor"
        descripcion="La licencia y los documentos de vehículos se habilitan con el perfil."
      >
        <a
          href="/chofer/perfil"
          class="inline-flex min-h-10 items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Ir a mi perfil
        </a>
      </EmptyState>
    {:else if errorCarga}
      <ErrorState
        mensaje={mensajeDeError(errorCarga)}
        detalle={detalleDeError(errorCarga)}
        reintentando={documentos.isFetching || vehiculos.isFetching}
        onReintentar={() => {
          void documentos.refetch();
          void vehiculos.refetch();
        }}
      />
    {:else}
      <section class="space-y-3" aria-labelledby="licencia-conductor">
        <h2 id="licencia-conductor" class="text-base font-semibold">Licencia de conducir</h2>
        {#key licenciaActual?.id ?? 'licencia-nueva'}
          <DocumentoFormulario
            id="licencia"
            titulo="Licencia de conducir"
            descripcion="Documento personal requerido para habilitar el perfil."
            documento={licenciaActual}
            guardando={licencia.isPending}
            erroresCampo={erroresLicencia}
            errorGeneral={errorGeneralLicencia}
            onGuardar={guardarLicencia}
          />
        {/key}
      </section>

      <section class="space-y-4 border-t pt-6" aria-labelledby="documentos-vehiculos">
        <div>
          <h2 id="documentos-vehiculos" class="text-base font-semibold">Documentos de vehículos</h2>
          <p class="text-sm text-muted-foreground">
            Cada vehículo necesita seguro y cédula vigentes para poder ser habilitado.
          </p>
        </div>

        {#if listaVehiculos.length === 0}
          <EmptyState
            titulo="No tenés vehículos registrados"
            descripcion="Registrá un vehículo para cargar su seguro y su cédula."
            icono={CarFront}
          >
            <a
              href="/chofer/vehiculos"
              class="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <CarFront class="size-4" aria-hidden="true" />
              Ir a mis vehículos
            </a>
          </EmptyState>
        {:else}
          {#each listaVehiculos as vehiculo (vehiculo.id)}
            <div class="space-y-3 rounded-lg border p-4">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-semibold">{vehiculo.patente}</h3>
                <span class="text-sm text-muted-foreground">
                  {vehiculo.marca}
                  {vehiculo.modelo}
                </span>
                <FileText class="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
              </div>

              {#each TIPOS_DOCUMENTO_VEHICULO as tipo (tipo)}
                {@const documento = documentoDe(listaDocumentos, tipo, vehiculo.id)}
                {#key `${vehiculo.id}-${tipo}-${documento?.id ?? 'nuevo'}`}
                  <DocumentoFormulario
                    id={`${vehiculo.id}-${tipo}`}
                    titulo={tipo === 'seguro' ? 'Seguro del vehículo' : 'Cédula verde'}
                    descripcion={`${vehiculo.patente} · ${vehiculo.marca} ${vehiculo.modelo}`}
                    {documento}
                    guardando={guardandoVehiculo(vehiculo.id, tipo)}
                    erroresCampo={erroresDeVehiculo(vehiculo.id, tipo)}
                    errorGeneral={errorGeneralDeVehiculo(vehiculo.id, tipo)}
                    onGuardar={(datos) => guardarDocumentoVehiculo(vehiculo.id, tipo, datos)}
                  />
                {/key}
              {/each}
            </div>
          {/each}
        {/if}
      </section>
    {/if}
  </CardContent>
</Card>
