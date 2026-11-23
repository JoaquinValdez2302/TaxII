<script lang="ts">
  import {
    CLASES_ESTADO_SOLICITUD,
    ETIQUETAS_ESTADO_SOLICITUD
  } from '$lib/features/operador/estado.js';
  import { formatearFecha, idCorto, resumenPunto } from '$lib/features/operador/formato.js';
  import type { SolicitudOperacion } from '$lib/features/operador/tipos.js';
  import BadgeEstado from './BadgeEstado.svelte';

  type Props = {
    solicitud: SolicitudOperacion;
  };

  let { solicitud }: Props = $props();
</script>

<article class="flex h-full flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p class="text-xs text-muted-foreground">
        Solicitud <span class="font-mono" title={solicitud.id}>#{idCorto(solicitud.id)}</span>
      </p>
      <h2 class="text-base font-semibold leading-snug">
        <span class="block break-words">{resumenPunto(solicitud.origen)}</span>
        <span class="flex items-start gap-1 text-sm font-normal text-muted-foreground">
          <span aria-hidden="true">→</span>
          <span class="sr-only">hacia</span>
          <span class="break-words">{resumenPunto(solicitud.destino)}</span>
        </span>
      </h2>
    </div>
    <BadgeEstado
      etiqueta={ETIQUETAS_ESTADO_SOLICITUD[solicitud.estado]}
      clase={CLASES_ESTADO_SOLICITUD[solicitud.estado]}
    />
  </header>

  <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
    <div>
      <dt class="text-muted-foreground">Creada</dt>
      <dd class="font-medium">{formatearFecha(solicitud.creadoEn)}</dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Cliente</dt>
      <dd class="break-all font-mono text-xs" title={solicitud.clienteUsuarioId}>
        {idCorto(solicitud.clienteUsuarioId)}
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Ofertas</dt>
      <dd class="font-medium">
        {solicitud.ofertasEmitidas} emitidas · {solicitud.ofertasVigentes} vigentes
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">Plazas</dt>
      <dd class="font-medium">{solicitud.plazas}</dd>
    </div>
  </dl>
</article>
