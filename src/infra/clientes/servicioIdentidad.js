export function crearServicioIdentidad({ repositorioUsuarios }) {
  return {
    async obtenerUsuario(usuarioId) {
      const usuario = await repositorioUsuarios.buscarPorId(usuarioId);
      return usuario ? usuario.aPublico() : null;
    },

    async obtenerUsuarios(usuarioIds = []) {
      const ids = [...new Set(usuarioIds)];
      if (!ids.length) return [];
      const usuarios = await repositorioUsuarios.buscarPorIds(ids);
      return usuarios.map((usuario) => usuario.aPublico());
    },
  };
}
