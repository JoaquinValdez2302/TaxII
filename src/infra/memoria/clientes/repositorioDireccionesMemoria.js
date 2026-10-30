import { ErrorDeConflicto } from '../../../dominio/errores.js';

export function crearRepositorioDireccionesMemoria() {
  const porId = new Map();

  function buscarPorEtiqueta(clienteId, etiqueta) {
    const buscada = etiqueta.toLowerCase();
    for (const direccion of porId.values()) {
      if (
        direccion.clienteId === clienteId &&
        direccion.etiqueta.toLowerCase() === buscada
      ) {
        return direccion;
      }
    }
    return null;
  }

  return {
    async listarPorCliente(clienteId) {
      return [...porId.values()]
        .filter((direccion) => direccion.clienteId === clienteId)
        .sort((a, b) => {
          if (a.favorita !== b.favorita) {
            return a.favorita ? -1 : 1;
          }
          const ultimoA = a.ultimoUsoEn?.getTime?.() ?? 0;
          const ultimoB = b.ultimoUsoEn?.getTime?.() ?? 0;
          if (ultimoA !== ultimoB) {
            return ultimoB - ultimoA;
          }
          return a.creadoEn.getTime() - b.creadoEn.getTime();
        });
    },

    async buscarPorId(id) {
      return porId.get(id) ?? null;
    },

    async buscarPorEtiqueta(clienteId, etiqueta) {
      return buscarPorEtiqueta(clienteId, etiqueta);
    },

    async contarPorCliente(clienteId) {
      return [...porId.values()].filter((direccion) => direccion.clienteId === clienteId)
        .length;
    },

    async guardar(direccion) {
      if (buscarPorEtiqueta(direccion.clienteId, direccion.etiqueta)) {
        throw new ErrorDeConflicto(
          'DIRECCION_ETIQUETA_DUPLICADA',
          'Ya existe una dirección con esa etiqueta.',
        );
      }
      porId.set(direccion.id, direccion);
    },

    async actualizar(direccion) {
      const existente = buscarPorEtiqueta(direccion.clienteId, direccion.etiqueta);
      if (existente && existente.id !== direccion.id) {
        throw new ErrorDeConflicto(
          'DIRECCION_ETIQUETA_DUPLICADA',
          'Ya existe una dirección con esa etiqueta.',
        );
      }
      porId.set(direccion.id, direccion);
    },

    async eliminar(id) {
      return porId.delete(id);
    },
  };
}
