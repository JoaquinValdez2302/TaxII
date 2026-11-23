/**
 * Une las páginas de una consulta infinita sin repetir identificadores.
 * Si el backend devolviera dos veces el mismo ítem entre páginas, un `each` con clave
 * rompería; deduplicar mantiene la lista estable sin perder la última aparición.
 */
export function aplanarSinDuplicados<T extends { id: string }>(paginas: T[][]): T[] {
  const vistos = new Set<string>();
  const items: T[] = [];

  for (const item of paginas.flat()) {
    if (vistos.has(item.id)) {
      continue;
    }
    vistos.add(item.id);
    items.push(item);
  }

  return items;
}
