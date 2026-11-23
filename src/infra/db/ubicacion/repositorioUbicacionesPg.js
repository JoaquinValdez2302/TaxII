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

    async guardarPosiciones(posiciones) {
      if (posiciones.length === 0) {
        return [];
      }

      const ids = posiciones.map(() => randomUUID());
      const parametros = [
        ids,
        posiciones.map((posicion) => posicion.conductorUsuarioId),
        posiciones.map((posicion) => posicion.latitud),
        posiciones.map((posicion) => posicion.longitud),
        posiciones.map((posicion) => posicion.exactitudM),
        posiciones.map((posicion) => posicion.rumbo),
        posiciones.map((posicion) => posicion.geohash),
        posiciones.map((posicion) => posicion.registradaEn),
        posiciones.map((posicion) => posicion.recibidaEn),
      ];

      return transaccion(pool, async (cliente) => {
        const { rows } = await cliente.query(
          `WITH entrada AS (
             SELECT *, row_number() OVER (
               PARTITION BY conductor_usuario_id
               ORDER BY registrada_en DESC, ordinal
             ) AS preferencia
             FROM unnest(
               $1::uuid[], $2::uuid[], $3::double precision[], $4::double precision[],
               $5::double precision[], $6::double precision[], $7::text[],
               $8::timestamptz[], $9::timestamptz[]
             ) WITH ORDINALITY AS t(
               id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo,
               geohash, registrada_en, recibida_en, ordinal
             )
           ), actualizadas AS (
             INSERT INTO ubicacion.posiciones_vigentes
               (${CAMPOS})
             SELECT conductor_usuario_id, latitud, longitud, exactitud_m, rumbo,
                    geohash, registrada_en, recibida_en
             FROM entrada
             WHERE preferencia = 1
             ON CONFLICT (conductor_usuario_id) DO UPDATE SET
               latitud = EXCLUDED.latitud,
               longitud = EXCLUDED.longitud,
               exactitud_m = EXCLUDED.exactitud_m,
               rumbo = EXCLUDED.rumbo,
               geohash = EXCLUDED.geohash,
               registrada_en = EXCLUDED.registrada_en,
               recibida_en = EXCLUDED.recibida_en
             WHERE ubicacion.posiciones_vigentes.registrada_en < EXCLUDED.registrada_en
             RETURNING conductor_usuario_id
           ), historial AS (
             INSERT INTO ubicacion.historial_posiciones
               (id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo,
                geohash, registrada_en, recibida_en)
             SELECT e.id, e.conductor_usuario_id, e.latitud, e.longitud, e.exactitud_m,
                    e.rumbo, e.geohash, e.registrada_en, e.recibida_en
             FROM entrada e
             JOIN actualizadas a USING (conductor_usuario_id)
             WHERE e.preferencia = 1
           )
           SELECT conductor_usuario_id FROM actualizadas`,
          parametros,
        );

        const actualizados = new Set(rows.map((fila) => fila.conductor_usuario_id));
        const ganadores = new Map();
        posiciones.forEach((posicion, indice) => {
          const actual = ganadores.get(posicion.conductorUsuarioId);
          if (actual === undefined || posicion.registradaEn > posiciones[actual].registradaEn) {
            ganadores.set(posicion.conductorUsuarioId, indice);
          }
        });

        return posiciones.map((posicion, indice) => (
          ganadores.get(posicion.conductorUsuarioId) === indice
          && actualizados.has(posicion.conductorUsuarioId)
            ? posicion
            : null
        ));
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
