export function crearRepositorioRecuperacionMemoria() {
  const porId = new Map();

  return {
    async crear(token) {
      porId.set(token.id, {
        ...token,
        expiraEn: new Date(token.expiraEn),
        usadoEn: token.usadoEn ? new Date(token.usadoEn) : null,
      });
    },

    async buscarPorHash(hashToken) {
      for (const token of porId.values()) {
        if (token.hashToken === hashToken) {
          return { ...token };
        }
      }
      return null;
    },

    async invalidarPendientesDeUsuario(usuarioId, fecha) {
      for (const token of porId.values()) {
        if (token.usuarioId === usuarioId && !token.usadoEn) {
          token.usadoEn = new Date(fecha);
        }
      }
    },

    async consumir(id, fecha) {
      const token = porId.get(id);
      if (!token || token.usadoEn) {
        return false;
      }
      token.usadoEn = new Date(fecha);
      return true;
    },
  };
}
