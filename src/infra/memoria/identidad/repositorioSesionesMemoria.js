export function crearRepositorioSesionesMemoria() {
  const sesiones = new Map();

  function activa(sesion, ahora) {
    return Boolean(
      sesion &&
        !sesion.revocadaEn &&
        sesion.expiraEn.getTime() > ahora.getTime(),
    );
  }

  return {
    async crear(sesion) {
      sesiones.set(sesion.id, {
        ...sesion,
        expiraEn: new Date(sesion.expiraEn),
        creadaEn: new Date(sesion.creadaEn),
        revocadaEn: sesion.revocadaEn ? new Date(sesion.revocadaEn) : null,
      });
    },

    async buscarActivaPorId(id, ahora) {
      const sesion = sesiones.get(id);
      return activa(sesion, ahora) ? { ...sesion } : null;
    },

    async buscarActivaPorHash(hashRefresco, ahora) {
      for (const sesion of sesiones.values()) {
        if (sesion.hashRefresco === hashRefresco && activa(sesion, ahora)) {
          return { ...sesion };
        }
      }
      return null;
    },

    async rotar(id, hashAnterior, hashNuevo, nuevaExpiracion, ahora) {
      const sesion = sesiones.get(id);
      if (
        !activa(sesion, ahora) ||
        sesion.hashRefresco !== hashAnterior
      ) {
        return null;
      }

      sesion.hashRefresco = hashNuevo;
      sesion.expiraEn = new Date(nuevaExpiracion);
      return { ...sesion };
    },

    async revocar(id, fecha) {
      const sesion = sesiones.get(id);
      if (sesion && !sesion.revocadaEn) {
        sesion.revocadaEn = new Date(fecha);
      }
    },

    async revocarTodasDeUsuario(usuarioId, fecha) {
      let revocadas = 0;
      for (const sesion of sesiones.values()) {
        if (sesion.usuarioId === usuarioId && !sesion.revocadaEn) {
          sesion.revocadaEn = new Date(fecha);
          revocadas += 1;
        }
      }
      return revocadas;
    },
  };
}
