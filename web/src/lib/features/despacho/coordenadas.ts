export interface Coordenadas {
  latitud: number;
  longitud: number;
}

export interface PuntoTexto {
  latitud: string;
  longitud: string;
}

/**
 * Normaliza un valor a número. Devuelve `null` si no es finito o si el texto
 * está vacío. No valida el rango geográfico.
 */
export function normalizarCoordenada(valor: string | number | null | undefined): number | null {
  if (valor === null || valor === undefined) {
    return null;
  }
  if (typeof valor === 'string' && valor.trim() === '') {
    return null;
  }
  const numero = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

export function coordenadasValidas(latitud: number, longitud: number): boolean {
  return (
    Number.isFinite(latitud) &&
    Number.isFinite(longitud) &&
    latitud >= -90 &&
    latitud <= 90 &&
    longitud >= -180 &&
    longitud <= 180
  );
}

export function mismoPunto(a: Coordenadas, b: Coordenadas): boolean {
  return a.latitud === b.latitud && a.longitud === b.longitud;
}

/** Redondea y convierte coordenadas válidas al formato de los inputs. */
export function puntoDesdeCoordenadas(
  latitud: number,
  longitud: number,
  decimales = 6
): PuntoTexto | null {
  if (!coordenadasValidas(latitud, longitud)) {
    return null;
  }
  const factor = 10 ** decimales;
  return {
    latitud: String(Math.round(latitud * factor) / factor),
    longitud: String(Math.round(longitud * factor) / factor)
  };
}

export function textoCoordenadas(latitud: string, longitud: string): string {
  const lat = normalizarCoordenada(latitud);
  const lon = normalizarCoordenada(longitud);
  if (lat === null || lon === null || !coordenadasValidas(lat, lon)) {
    return 'Sin definir';
  }
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
