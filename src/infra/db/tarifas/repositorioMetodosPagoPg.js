import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { MetodoPago } from '../../../dominio/tarifas/modelos.js';
import { MAXIMO_METODOS_PAGO } from '../../../dominio/tarifas/valores.js';

const COLUMNAS = `id, usuario_id, tipo, marca, ultimos4, token, alias, predeterminado,
  estado, creado_en, actualizado_en`;

function mapearMetodo(fila) {
  return fila && new MetodoPago({
    id: fila.id,
    usuarioId: fila.usuario_id,
    tipo: fila.tipo,
    marca: fila.marca,
    ultimos4: fila.ultimos4,
    token: fila.token,
    alias: fila.alias,
    predeterminado: fila.predeterminado,
    estado: fila.estado,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

async function transaccion(pool, ejecutar) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await ejecutar(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}

/**
 * Adaptador PostgreSQL de `RepositorioMetodosPago` (esquema `tarifas`, tabla `metodos_pago`).
 *
 * El alta y el cambio de predeterminado se serializan por usuario. En el alta se toma un
 * advisory lock de transacción antes de contar los métodos activos, porque bloquear filas
 * existentes no alcanza cuando el usuario todavía no tiene ninguna: dos altas concurrentes
 * podrían superar el tope o crear dos predeterminados. En el cambio de predeterminado se
 * bloquean las filas activas con `SELECT ... FOR UPDATE` en orden de `id`, de modo que dos
 * cambios simultáneos no se pisan ni pueden dejar dos predeterminados.
 */
export function crearRepositorioMetodosPagoPg(pool) {
  return {
    async crear(metodo) {
      return transaccion(pool, async (cliente) => {
        await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
          metodo.usuarioId,
        ]);

        const { rows: conteo } = await cliente.query(
          `SELECT count(*)::integer AS activos
             FROM tarifas.metodos_pago
            WHERE usuario_id = $1 AND estado = 'activo'`,
          [metodo.usuarioId],
        );
        const activos = conteo[0].activos;
        if (activos >= MAXIMO_METODOS_PAGO) {
          throw new ErrorDeConflicto(
            'LIMITE_METODOS_ALCANZADO',
            `Un pasajero no puede tener más de ${MAXIMO_METODOS_PAGO} métodos de pago activos.`,
          );
        }

        // El primero activo queda predeterminado sin que el cliente lo pida.
        const predeterminado = activos === 0;
        const { rows } = await cliente.query(
          `INSERT INTO tarifas.metodos_pago
             (id, usuario_id, tipo, marca, ultimos4, token, alias, predeterminado, estado,
              creado_en, actualizado_en)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING ${COLUMNAS}`,
          [
            metodo.id,
            metodo.usuarioId,
            metodo.tipo,
            metodo.marca,
            metodo.ultimos4,
            metodo.token,
            metodo.alias,
            predeterminado,
            metodo.estado,
            metodo.creadoEn,
            metodo.actualizadoEn,
          ],
        );
        return mapearMetodo(rows[0]);
      });
    },

    async listarActivosPorUsuario(usuarioId) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNAS}
           FROM tarifas.metodos_pago
          WHERE usuario_id = $1 AND estado = 'activo'
          ORDER BY creado_en DESC, id DESC`,
        [usuarioId],
      );
      return rows.map(mapearMetodo);
    },

    async buscarPorId(id) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNAS} FROM tarifas.metodos_pago WHERE id = $1`,
        [id],
      );
      return mapearMetodo(rows[0]);
    },

    async actualizar(metodo) {
      try {
        const { rows } = await pool.query(
          `UPDATE tarifas.metodos_pago
              SET alias = $2, predeterminado = $3, actualizado_en = $4
            WHERE id = $1 AND usuario_id = $5 AND estado = 'activo'
            RETURNING ${COLUMNAS}`,
          [
            metodo.id,
            metodo.alias,
            metodo.predeterminado,
            metodo.actualizadoEn,
            metodo.usuarioId,
          ],
        );
        return mapearMetodo(rows[0]);
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto(
            'METODO_PAGO_PREDETERMINADO_EN_CONFLICTO',
            'Ya existe otro método de pago predeterminado.',
          );
        }
        throw error;
      }
    },

    async marcarPredeterminado({ usuarioId, metodoId, ahora }) {
      return transaccion(pool, async (cliente) => {
        // `ORDER BY id` fija un orden de bloqueo estable entre transacciones concurrentes.
        await cliente.query(
          `SELECT id
             FROM tarifas.metodos_pago
            WHERE usuario_id = $1 AND estado = 'activo'
            ORDER BY id
            FOR UPDATE`,
          [usuarioId],
        );

        await cliente.query(
          `UPDATE tarifas.metodos_pago
              SET predeterminado = false, actualizado_en = $2
            WHERE usuario_id = $1 AND estado = 'activo' AND predeterminado`,
          [usuarioId, ahora],
        );

        const { rows } = await cliente.query(
          `UPDATE tarifas.metodos_pago
              SET predeterminado = true, actualizado_en = $3
            WHERE id = $1 AND usuario_id = $2 AND estado = 'activo'
            RETURNING ${COLUMNAS}`,
          [metodoId, usuarioId, ahora],
        );
        return mapearMetodo(rows[0]);
      });
    },

    async eliminar({ id, ahora }) {
      const { rowCount } = await pool.query(
        `UPDATE tarifas.metodos_pago
            SET estado = 'eliminado', predeterminado = false, actualizado_en = $2
          WHERE id = $1 AND estado = 'activo'`,
        [id, ahora],
      );
      return rowCount > 0;
    },
  };
}
