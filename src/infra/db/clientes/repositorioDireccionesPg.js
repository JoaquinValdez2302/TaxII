import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { DireccionFrecuente } from '../../../dominio/clientes/DireccionFrecuente.js';

function mapear(fila) {
  if (!fila) {
    return null;
  }

  return new DireccionFrecuente({
    id: fila.id,
    clienteId: fila.cliente_id,
    etiqueta: fila.etiqueta,
    direccion: fila.direccion,
    tipo: fila.tipo,
    latitud: fila.latitud,
    longitud: fila.longitud,
    favorita: fila.favorita,
    ultimoUsoEn: fila.ultimo_uso_en,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

const CAMPOS = `id, cliente_id, etiqueta, direccion, tipo, latitud, longitud,
  favorita, ultimo_uso_en, creado_en, actualizado_en`;

export function crearRepositorioDireccionesPg(pool) {
  return {
    async listarPorCliente(clienteId) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.direcciones
          WHERE cliente_id = $1
          ORDER BY favorita DESC, ultimo_uso_en DESC NULLS LAST, creado_en ASC`,
        [clienteId],
      );
      return rows.map(mapear);
    },

    async buscarPorId(id) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.direcciones
          WHERE id = $1`,
        [id],
      );
      return mapear(rows[0]);
    },

    async buscarPorEtiqueta(clienteId, etiqueta) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.direcciones
          WHERE cliente_id = $1 AND lower(etiqueta) = lower($2)`,
        [clienteId, etiqueta],
      );
      return mapear(rows[0]);
    },

    async contarPorCliente(clienteId) {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS total
           FROM clientes.direcciones
          WHERE cliente_id = $1`,
        [clienteId],
      );
      return rows[0].total;
    },

    async guardar(direccion) {
      try {
        await pool.query(
          `INSERT INTO clientes.direcciones
             (id, cliente_id, etiqueta, direccion, tipo, latitud, longitud,
              favorita, ultimo_uso_en, creado_en, actualizado_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            direccion.id,
            direccion.clienteId,
            direccion.etiqueta,
            direccion.direccion,
            direccion.tipo,
            direccion.latitud,
            direccion.longitud,
            direccion.favorita,
            direccion.ultimoUsoEn,
            direccion.creadoEn,
            direccion.actualizadoEn,
          ],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto(
            'DIRECCION_ETIQUETA_DUPLICADA',
            'Ya existe una dirección con esa etiqueta.',
          );
        }
        throw error;
      }
    },

    async actualizar(direccion) {
      try {
        await pool.query(
          `UPDATE clientes.direcciones
              SET etiqueta = $2,
                  direccion = $3,
                  tipo = $4,
                  latitud = $5,
                  longitud = $6,
                  favorita = $7,
                  ultimo_uso_en = $8,
                  actualizado_en = $9
            WHERE id = $1`,
          [
            direccion.id,
            direccion.etiqueta,
            direccion.direccion,
            direccion.tipo,
            direccion.latitud,
            direccion.longitud,
            direccion.favorita,
            direccion.ultimoUsoEn,
            direccion.actualizadoEn,
          ],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto(
            'DIRECCION_ETIQUETA_DUPLICADA',
            'Ya existe una dirección con esa etiqueta.',
          );
        }
        throw error;
      }
    },

    async eliminar(id) {
      const { rowCount } = await pool.query(
        `DELETE FROM clientes.direcciones
          WHERE id = $1`,
        [id],
      );
      return rowCount > 0;
    },
  };
}
