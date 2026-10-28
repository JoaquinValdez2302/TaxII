export function crearRepositorioIdempotenciaMemoria() {
  const registros = new Map();

  function claveDe(alcance, clave) {
    return `${alcance}\u0000${clave}`;
  }

  return {
    async reservar({ id, alcance, clave, huella, ahora, expiraEn }) {
      const indice = claveDe(alcance, clave);
      const actual = registros.get(indice);

      if (!actual || actual.expiraEn.getTime() <= ahora.getTime()) {
        registros.set(indice, {
          id,
          huella,
          estado: 'en_proceso',
          estadoHttp: null,
          respuesta: null,
          expiraEn: new Date(expiraEn),
        });
        return { tipo: 'nueva', id };
      }

      if (actual.huella !== huella) {
        return { tipo: 'huella_distinta' };
      }

      if (actual.estado === 'completada') {
        return {
          tipo: 'completada',
          estadoHttp: actual.estadoHttp,
          respuesta: actual.respuesta,
        };
      }

      return { tipo: 'en_proceso' };
    },

    async completar({ id, estadoHttp, respuesta, ahora: _ahora }) {
      for (const registro of registros.values()) {
        if (registro.id === id && registro.estado === 'en_proceso') {
          registro.estado = 'completada';
          registro.estadoHttp = estadoHttp;
          registro.respuesta = respuesta;
          return;
        }
      }
    },

    async liberar(id) {
      for (const [indice, registro] of registros) {
        if (registro.id === id && registro.estado === 'en_proceso') {
          registros.delete(indice);
          return;
        }
      }
    },
  };
}
