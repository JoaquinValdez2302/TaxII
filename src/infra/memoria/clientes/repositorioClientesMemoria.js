export function crearRepositorioClientesMemoria() {
  const porId = new Map();
  const porUsuarioId = new Map();

  return {
    async buscarPorUsuarioId(usuarioId) {
      return porUsuarioId.get(usuarioId) ?? null;
    },

    async buscarPorId(id) {
      return porId.get(id) ?? null;
    },

    async guardar(cliente) {
      const anterior = porUsuarioId.get(cliente.usuarioId);
      if (anterior && anterior.id !== cliente.id) {
        porId.delete(anterior.id);
      }
      porId.set(cliente.id, cliente);
      porUsuarioId.set(cliente.usuarioId, cliente);
      return cliente;
    },

    cantidad() {
      return porId.size;
    },
  };
}
