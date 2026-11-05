const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
export const RADIO_TIERRA_METROS = 6_371_000;
const METROS_POR_GRADO_LATITUD = 111_320;

export function coordenadasValidas(latitud, longitud) {
  return typeof latitud === 'number' && Number.isFinite(latitud) &&
    typeof longitud === 'number' && Number.isFinite(longitud) &&
    latitud >= -90 && latitud <= 90 && longitud >= -180 && longitud <= 180;
}

export function codificarGeohash(latitud, longitud, precision = 6) {
  const caracteres = [];
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let par = true;
  let bits = 0;
  let indice = 0;

  while (caracteres.length < precision) {
    if (par) {
      const mitad = (lngMin + lngMax) / 2;
      if (longitud >= mitad) {
        indice = (indice << 1) | 1;
        lngMin = mitad;
      } else {
        indice <<= 1;
        lngMax = mitad;
      }
    } else {
      const mitad = (latMin + latMax) / 2;
      if (latitud >= mitad) {
        indice = (indice << 1) | 1;
        latMin = mitad;
      } else {
        indice <<= 1;
        latMax = mitad;
      }
    }
    par = !par;
    bits += 1;
    if (bits === 5) {
      caracteres.push(BASE32[indice]);
      bits = 0;
      indice = 0;
    }
  }
  return caracteres.join('');
}

export function decodificarGeohash(geohash) {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let par = true;

  for (const caracter of geohash) {
    const indice = BASE32.indexOf(caracter);
    if (indice < 0) {
      return null;
    }
    for (let bit = 4; bit >= 0; bit -= 1) {
      const activo = (indice >> bit) & 1;
      if (par) {
        const mitad = (lngMin + lngMax) / 2;
        if (activo) {
          lngMin = mitad;
        } else {
          lngMax = mitad;
        }
      } else {
        const mitad = (latMin + latMax) / 2;
        if (activo) {
          latMin = mitad;
        } else {
          latMax = mitad;
        }
      }
      par = !par;
    }
  }

  return {
    latitudCentro: (latMin + latMax) / 2,
    longitudCentro: (lngMin + lngMax) / 2,
    latitudMitad: (latMax - latMin) / 2,
    longitudMitad: (lngMax - lngMin) / 2,
  };
}

export function celdasCercanas(latitud, longitud, radioMetros, precision = 6) {
  const celda = decodificarGeohash(codificarGeohash(latitud, longitud, precision));
  const altoMetros = celda.latitudMitad * 2 * METROS_POR_GRADO_LATITUD;
  const cosenoLatitud = Math.cos((latitud * Math.PI) / 180);
  const anchoMetros = celda.longitudMitad * 2 * METROS_POR_GRADO_LATITUD * cosenoLatitud;
  const pasos = Math.ceil(radioMetros / Math.min(altoMetros, anchoMetros)) + 1;
  const celdas = new Set();

  for (let fila = -pasos; fila <= pasos; fila += 1) {
    for (let columna = -pasos; columna <= pasos; columna += 1) {
      celdas.add(codificarGeohash(
        latitud + (fila * altoMetros) / METROS_POR_GRADO_LATITUD,
        longitud + (columna * anchoMetros) / (METROS_POR_GRADO_LATITUD * cosenoLatitud),
        precision,
      ));
    }
  }
  return [...celdas];
}

export function distanciaHaversine(a, b) {
  const aRad = (grados) => (grados * Math.PI) / 180;
  const dLatitud = aRad(b.latitud - a.latitud);
  const dLongitud = aRad(b.longitud - a.longitud);
  const sinLatitud = Math.sin(dLatitud / 2);
  const sinLongitud = Math.sin(dLongitud / 2);
  const h = sinLatitud * sinLatitud +
    Math.cos(aRad(a.latitud)) * Math.cos(aRad(b.latitud)) * sinLongitud * sinLongitud;
  return 2 * RADIO_TIERRA_METROS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function duracionEstimada(distanciaMetros, velocidadPromedioKmh) {
  const velocidadMetrosSegundo = velocidadPromedioKmh / 3.6;
  return Math.max(1, Math.round(distanciaMetros / velocidadMetrosSegundo));
}

export function exactitudValida(valor) {
  return valor === null || valor === undefined ||
    (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0);
}

export function rumboValido(valor) {
  return valor === null || valor === undefined ||
    (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor < 360);
}
