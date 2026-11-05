import { distanciaHaversine, duracionEstimada } from '../../../dominio/ubicacion/valores.js';

function huella(texto) {
  let valor = 5381;
  for (let indice = 0; indice < texto.length; indice += 1) {
    valor = ((valor << 5) + valor + texto.charCodeAt(indice)) >>> 0;
  }
  return valor;
}

export function crearServicioMapasHaversine({ velocidadPromedioKmh = 25 }) {
  return {
    async geocodificar({ direccion }) {
      const normalizada = String(direccion ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!normalizada) {
        return null;
      }
      const latitud = -90 + (huella(`${normalizada}:lat`) % 18_000) / 100;
      const longitud = -180 + (huella(`${normalizada}:lng`) % 36_000) / 100;
      return { direccionNormalizada: normalizada, latitud, longitud };
    },

    async estimarRuta({ origen, destino }) {
      const distancia = distanciaHaversine(origen, destino);
      return {
        distanciaMetros: Math.round(distancia),
        duracionSegundos: duracionEstimada(distancia, velocidadPromedioKmh),
      };
    },
  };
}
