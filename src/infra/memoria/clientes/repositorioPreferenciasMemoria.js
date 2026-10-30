export function crearRepositorioPreferenciasMemoria() {
  const porClienteId = new Map();

  return {
    async buscarPorCliente(clienteId) {
      return porClienteId.get(clienteId) ?? null;
    },

    async guardar(preferencias) {
      porClienteId.set(preferencias.clienteId, preferencias);
    },
  };
}
