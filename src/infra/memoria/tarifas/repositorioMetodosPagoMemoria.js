import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { MetodoPago } from '../../../dominio/tarifas/modelos.js';
import { MAXIMO_METODOS_PAGO } from '../../../dominio/tarifas/valores.js';

/**
 * Adaptador en memoria de `RepositorioMetodosPago`. Reproduce la semántica del adaptador
 * PostgreSQL: el primer método activo es predeterminado, hay un tope de
 * `MAXIMO_METODOS_PAGO`, existe como máximo un predeterminado y el borrado es lógico.
 *
 * Las operaciones que deciden el predeterminado no tienen `await` intermedio, así que en
 * Node son atómicas. La garantía real del índice único parcial y del `FOR UPDATE` se prueba
 * en `tests/integracion/tarifas-metodos-pago-pg.test.js`.
 */
export function crearRepositorioMetodosPagoMemoria() {
  const porId = new Map();
  const clonar = (valor) => valor && new MetodoPago(structuredClone(valor));

  function activosDe(usuarioId) {
    return [...porId.values()].filter(
      (metodo) => metodo.usuarioId === usuarioId && metodo.estado === 'activo',
    );
  }

  return {
    async crear(metodo) {
      const activos = activosDe(metodo.usuarioId);
      if (activos.length >= MAXIMO_METODOS_PAGO) {
        throw new ErrorDeConflicto(
          'LIMITE_METODOS_ALCANZADO',
          `Un pasajero no puede tener más de ${MAXIMO_METODOS_PAGO} métodos de pago activos.`,
        );
      }

      // El primero activo queda predeterminado sin importar lo que haya pedido el cliente.
      const guardado = new MetodoPago({
        ...structuredClone(metodo),
        predeterminado: activos.length === 0,
      });
      porId.set(guardado.id, guardado);
      return clonar(guardado);
    },

    async listarActivosPorUsuario(usuarioId) {
      return activosDe(usuarioId)
        .sort((a, b) => {
          const creadoA = new Date(a.creadoEn).getTime();
          const creadoB = new Date(b.creadoEn).getTime();
          if (creadoA !== creadoB) return creadoB - creadoA;
          return b.id.localeCompare(a.id);
        })
        .map(clonar);
    },

    async buscarPorId(id) {
      return clonar(porId.get(id)) ?? null;
    },

    async actualizar(metodo) {
      const existente = porId.get(metodo.id);
      if (!existente || existente.estado !== 'activo' || existente.usuarioId !== metodo.usuarioId) {
        return null;
      }
      // Paridad con el índice único parcial: no puede haber dos predeterminados activos.
      // El caso de uso usa `marcarPredeterminado` para el cambio real, que desmarca el previo.
      if (metodo.predeterminado) {
        const otro = activosDe(metodo.usuarioId).find(
          (candidato) => candidato.id !== metodo.id && candidato.predeterminado,
        );
        if (otro) {
          throw new ErrorDeConflicto(
            'METODO_PAGO_PREDETERMINADO_EN_CONFLICTO',
            'Ya existe otro método de pago predeterminado.',
          );
        }
      }
      const actualizado = new MetodoPago(structuredClone(metodo));
      porId.set(actualizado.id, actualizado);
      return clonar(actualizado);
    },

    async marcarPredeterminado({ usuarioId, metodoId, ahora }) {
      const activos = activosDe(usuarioId);
      const objetivo = activos.find((metodo) => metodo.id === metodoId);
      if (!objetivo) return null;

      for (const metodo of activos) {
        porId.set(metodo.id, new MetodoPago({
          ...metodo,
          predeterminado: metodo.id === metodoId,
          actualizadoEn: new Date(ahora),
        }));
      }
      return clonar(porId.get(metodoId));
    },

    async eliminar({ id, ahora }) {
      const existente = porId.get(id);
      if (!existente || existente.estado !== 'activo') return false;
      porId.set(id, new MetodoPago({
        ...existente,
        estado: 'eliminado',
        predeterminado: false,
        actualizadoEn: new Date(ahora),
      }));
      return true;
    },
  };
}
