/**
 * Une las páginas de una consulta infinita sin repetir elementos.
 *
 * Los conductores se identifican por `usuarioId` y los vehículos por `id`; el
 * cursor es un desplazamiento, así que una fila nueva puede empujar un ítem a la
 * página siguiente y duplicarlo. Deduplicar mantiene la lista estable sin perder
 * la última aparición.
 */
export function aplanarSinDuplicados<T>(paginas: T[][], clave: (item: T) => string): T[] {
  const vistos = new Set<string>();
  const items: T[] = [];

  for (const item of paginas.flat()) {
    const id = clave(item);
    if (vistos.has(id)) {
      continue;
    }
    vistos.add(id);
    items.push(item);
  }

  return items;
}
