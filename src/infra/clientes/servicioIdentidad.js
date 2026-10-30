export function crearServicioIdentidad({ repositorioUsuarios }) {
  return {
    async obtenerUsuario(usuarioId) {
      const usuario = await repositorioUsuarios.buscarPorId(usuarioId);
      return usuario ? usuario.aPublico() : null;
    },
  };
}
