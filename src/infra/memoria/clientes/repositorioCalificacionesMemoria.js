import { ErrorDeConflicto } from '../../../dominio/errores.js';

export function crearRepositorioCalificacionesMemoria() {
  const porId = new Map();
  const porClienteYViaje = new Map();

  function clave(clienteId, viajeId) {
    return `${clienteId}:${viajeId}`;
  }

  return {
    async buscarPorClienteYViaje(clienteId, viajeId) {
      return porClienteYViaje.get(clave(clienteId, viajeId)) ?? null;
    },

    async listarPorCliente(clienteId, limite = 50) {
      return [...porId.values()]
        .filter((calificacion) => calificacion.clienteId === clienteId)
        .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime())
        .slice(0, limite);
    },

    async guardar(calificacion) {
      const indice = clave(calificacion.clienteId, calificacion.viajeId);
      if (porClienteYViaje.has(indice)) {
        throw new ErrorDeConflicto(
          'CALIFICACION_DUPLICADA',
          'El viaje ya fue calificado por este cliente.',
        );
      }
      porId.set(calificacion.id, calificacion);
      porClienteYViaje.set(indice, calificacion);
    },
  };
}
