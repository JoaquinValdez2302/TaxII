import { randomUUID } from 'node:crypto';

/**
 * Historial durable de posiciones de M4 (esquema `ubicacion.historial_posiciones`).
 *
 * Implementa sólo el puerto `HistorialUbicaciones`: guarda y poda el historial, sin tocar
 * `posiciones_vigentes`. La vigencia puede vivir en PostgreSQL o en Redis (ADR 12); en ambos
 * casos el historial completo se conserva acá y el repositorio de vigencia delega la
 * escritura. No devuelve entidades: el historial es escritura pura.
 */
const CAMPOS = `conductor_usuario_id, latitud, longitud, exactitud_m, rumbo, geohash,
  registrada_en, recibida_en`;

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

export function crearHistorialUbicacionesPg(pool) {
  return {
    async guardarPosicion(posicion) {
      return transaccion(pool, async (cliente) => {
        await cliente.query(
          `INSERT INTO ubicacion.historial_posiciones
             (id, ${CAMPOS})
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            randomUUID(), posicion.conductorUsuarioId, posicion.latitud,
            posicion.longitud, posicion.exactitudM, posicion.rumbo, posicion.geohash,
            posicion.registradaEn, posicion.recibidaEn,
          ],
        );
      });
    },

    async guardarPosiciones(posiciones) {
      if (posiciones.length === 0) {
        return [];
      }

      const parametros = [
        posiciones.map(() => randomUUID()),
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
        await cliente.query(
          `INSERT INTO ubicacion.historial_posiciones
             (id, ${CAMPOS})
           SELECT id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo,
                  geohash, registrada_en, recibida_en
           FROM unnest(
             $1::uuid[], $2::uuid[], $3::double precision[], $4::double precision[],
             $5::double precision[], $6::double precision[], $7::text[],
             $8::timestamptz[], $9::timestamptz[]
           ) AS t(
             id, conductor_usuario_id, latitud, longitud, exactitud_m, rumbo,
             geohash, registrada_en, recibida_en
           )`,
          parametros,
        );
      });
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
