import { randomUUID } from 'node:crypto';
import { Posicion } from '../../../dominio/ubicacion/modelos.js';

const CAMPOS = `conductor_usuario_id, latitud, longitud, exactitud_m, rumbo, geohash,
  registrada_en, recibida_en`;

function mapear(fila) {
  return fila && new Posicion({
    conductorUsuarioId: fila.conductor_usuario_id,
    latitud: fila.latitud,
    longitud: fila.longitud,
    exactitudM: fila.exactitud_m,
    rumbo: fila.rumbo,
    geohash: fila.geohash,
    registradaEn: fila.registrada_en,
    recibidaEn: fila.recibida_en,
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
    await cliente.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    cliente.release();
  }
}

export function crearRepositorioUbicacionesPg(pool) {
  return {
    async guardarPosicion(posicion) {
      return transaccion(pool, async (cliente) => {
        const { rows } = await cliente.query(
          `INSERT INTO ubicacion.posiciones_vigentes
             (conductor_usuario_id, latitud, longitud, exactitud_m, rumbo, geohash,
              registrada_en, recibida_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (conductor_usuario_id) DO UPDATE SET
             latitud = EXCLUDED.latitud,
             longitud = EXCLUDED.longitud,
             exactitud_m = EXCLUDED.exactitud_m,
             rumbo = EXCLUDED.rumbo,
             geohash = EXCLUDED.geohash,
             registrada_en = EXCLUDED.registrada_en,
             recibida_en = EXCLUDED.recibida_en
           WHERE ubicacion.posiciones_vigentes.registrada_en < EXCLUDED.registrada_en
           RETURNING ${CAMPOS}`,
          [
            posicion.conductorUsuarioId, posicion.latitud, posicion.longitud,
            posicion.exactitudM, posicion.rumbo, posicion.geohash,
            posicion.registradaEn, posicion.recibidaEn,
          ],
        );
        if (rows.length === 0) {
          return null;
        }
        await cliente.query(
          `INSERT INTO ubicacion.historial_posiciones
             (id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo, geohash,
              registrada_en, recibida_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            randomUUID(), posicion.conductorUsuarioId, posicion.latitud,
            posicion.longitud, posicion.exactitudM, posicion.rumbo, posicion.geohash,
            posicion.registradaEn, posicion.recibidaEn,
          ],
        );
        return mapear(rows[0]);
      });
    },

    async obtenerVigente(usuarioId) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS} FROM ubicacion.posiciones_vigentes WHERE conductor_usuario_id = $1`,
        [usuarioId],
      );
      return rows[0] ? mapear(rows[0]) : null;
    },

    async buscarVigentesEnCeldas({ geohashes, desde }) {
      if (!geohashes.length) {
        return [];
      }
      const { rows } = await pool.query(
        `SELECT ${CAMPOS} FROM ubicacion.posiciones_vigentes
         WHERE geohash = ANY($1::text[]) AND recibida_en >= $2`,
        [geohashes, desde],
      );
      return rows.map(mapear);
    },

    async limpiarExpiradas({ hasta }) {
      const { rowCount } = await pool.query(
        'DELETE FROM ubicacion.posiciones_vigentes WHERE recibida_en < $1',
        [hasta],
      );
      return rowCount;
    },

    async podarHistorial({ hasta }) {
      const { rowCount } = await pool.query(
        'DELETE FROM ubicacion.historial_posiciones WHERE recibida_en < $1',
        [hasta],
      );
      return rowCount;
    },
  };
}
