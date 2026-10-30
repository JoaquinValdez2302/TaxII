import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { CalificacionConductor } from '../../../dominio/clientes/CalificacionConductor.js';

function mapear(fila) {
  if (!fila) {
    return null;
  }

  return new CalificacionConductor({
    id: fila.id,
    clienteId: fila.cliente_id,
    viajeId: fila.viaje_id,
    conductorId: fila.conductor_id,
    puntaje: fila.puntaje,
    comentario: fila.comentario,
    creadoEn: fila.creado_en,
  });
}

const CAMPOS = `id, cliente_id, viaje_id, conductor_id, puntaje, comentario, creado_en`;

export function crearRepositorioCalificacionesPg(pool) {
  return {
    async buscarPorClienteYViaje(clienteId, viajeId) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.calificaciones
          WHERE cliente_id = $1 AND viaje_id = $2`,
        [clienteId, viajeId],
      );
      return mapear(rows[0]);
    },

    async listarPorCliente(clienteId, limite = 50) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.calificaciones
          WHERE cliente_id = $1
          ORDER BY creado_en DESC
          LIMIT $2`,
        [clienteId, limite],
      );
      return rows.map(mapear);
    },

    async guardar(calificacion) {
      try {
        await pool.query(
          `INSERT INTO clientes.calificaciones
             (id, cliente_id, viaje_id, conductor_id, puntaje, comentario, creado_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            calificacion.id,
            calificacion.clienteId,
            calificacion.viajeId,
            calificacion.conductorId,
            calificacion.puntaje,
            calificacion.comentario,
            calificacion.creadoEn,
          ],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto(
            'CALIFICACION_DUPLICADA',
            'El viaje ya fue calificado por este cliente.',
          );
        }
        throw error;
      }
    },
  };
}
