export function crearRepositorioUbicacionesMemoria() {
  const vigentes = new Map();
  const historial = [];

  async function guardarPosicion(posicion) {
    const actual = vigentes.get(posicion.conductorUsuarioId);
    if (actual && actual.registradaEn >= posicion.registradaEn) {
      return null;
    }
    vigentes.set(posicion.conductorUsuarioId, posicion);
    historial.push(posicion);
    return posicion;
  }

  return {
    guardarPosicion,

    async guardarPosiciones(posiciones) {
      const resultados = [];
      for (const posicion of posiciones) {
        resultados.push(await guardarPosicion(posicion));
      }
      return resultados;
    },

    async obtenerVigente(usuarioId) {
      return vigentes.get(usuarioId) ?? null;
    },

    async buscarVigentesEnCeldas({ geohashes, desde }) {
      return [...vigentes.values()].filter(
        (posicion) => geohashes.includes(posicion.geohash) && posicion.recibidaEn >= desde,
      );
    },

    async limpiarExpiradas({ hasta }) {
      let contador = 0;
      for (const [clave, posicion] of vigentes) {
        if (posicion.recibidaEn < hasta) {
          vigentes.delete(clave);
          contador += 1;
        }
      }
      return contador;
    },

    async podarHistorial({ hasta }) {
      const antes = historial.length;
      for (let indice = historial.length - 1; indice >= 0; indice -= 1) {
        if (historial[indice].recibidaEn < hasta) {
          historial.splice(indice, 1);
        }
      }
      return antes - historial.length;
    },
  };
}
