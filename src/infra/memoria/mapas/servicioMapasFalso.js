export function crearServicioMapasFalso({
  distanciaMetros = 1_500,
  duracionSegundos = 300,
  coordenadas = { latitud: -34.6, longitud: -58.4 },
} = {}) {
  return {
    async geocodificar({ direccion }) {
      const normalizada = String(direccion ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!normalizada) {
        return null;
      }
      return { direccionNormalizada: normalizada, ...coordenadas };
    },

    async estimarRuta() {
      return { distanciaMetros, duracionSegundos };
    },
  };
}
