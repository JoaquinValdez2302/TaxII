<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { CarFront, LoaderCircle } from '@lucide/svelte';
  import { opcionesConteoCercanos } from '../queries.js';
  import type { FiltrosConteoCercanos } from '../tipos.js';

  type Props = {
    /** `null` mientras no haya un punto elegido: no se consulta nada. */
    filtros: FiltrosConteoCercanos | null;
  };

  let { filtros }: Props = $props();

  /**
   * El punto se consulta recién cuando deja de moverse.
   *
   * La clave de caché redondea a cuatro decimales, lo que evita repetir la consulta por un
   * desplazamiento de pocos metros, pero no sirve para un punto que cambia de verdad en cada
   * paso: arrastrar el marcador por la ciudad, o escribir una coordenada dígito por dígito en
   * el camino degradado, produce una clave distinta por evento. En la salida de los tests se
   * veía la secuencia completa —`-5`, `-58`, `-58.3`, `-58.38`, `-58.381`— y cada una era una
   * petición. Con esta espera, sólo sale la última.
   */
  const ESPERA_MS = 400;

  let filtrosEstables = $state<FiltrosConteoCercanos | null>(null);

  $effect(() => {
    const pedidos = filtros;
    if (pedidos === null) {
      filtrosEstables = null;
      return;
    }
    const temporizador = setTimeout(() => {
      filtrosEstables = pedidos;
    }, ESPERA_MS);
    return () => clearTimeout(temporizador);
  });

  const consulta = createQuery(() => opcionesConteoCercanos(filtrosEstables));

  const cantidad = $derived(consulta.data?.cantidad ?? 0);
  const hayMas = $derived(consulta.data?.topeAlcanzado ?? false);

  const texto = $derived.by(() => {
    if (cantidad === 0) {
      return 'No hay choferes disponibles cerca de este punto';
    }
    const sufijo = hayMas ? ' o más' : '';
    return cantidad === 1
      ? '1 chofer disponible cerca'
      : `${cantidad}${sufijo} choferes disponibles cerca`;
  });
</script>

{#if filtros}
  <p
    class="flex items-center gap-2 rounded-md border px-3 py-2 text-sm {cantidad > 0
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : 'border-amber-200 bg-amber-50 text-amber-900'}"
    aria-live="polite"
  >
    {#if filtrosEstables === null || consulta.isPending}
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      <span>Buscando choferes cerca del origen…</span>
    {:else if consulta.isError}
      <!-- Un conteo que no se pudo leer no es un error de la pantalla: el viaje se puede pedir
           igual, y el servidor es el que decide si hay alguien. Se dice y se sigue. -->
      <CarFront class="size-4" aria-hidden="true" />
      <span>No pudimos contar los choferes cerca. Podés pedir el viaje igual.</span>
    {:else}
      <CarFront class="size-4" aria-hidden="true" />
      <span>{texto}</span>
      {#if cantidad === 0}
        <span class="text-amber-800">· podés pedirlo y seguimos buscando</span>
      {/if}
    {/if}
  </p>
{/if}
