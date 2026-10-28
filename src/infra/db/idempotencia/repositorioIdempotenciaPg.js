function mapear(fila) {
  if (!fila) {
    return null;
  }

  return {
    id: fila.id,
    huella: fila.huella,
    estado: fila.estado,
    estadoHttp: fila.estado_http,
    respuesta: fila.respuesta,
    expiraEn: fila.expira_en,
  };
}

export function crearRepositorioIdempotenciaPg(pool) {
  return {
    async reservar({ id, alcance, clave, huella, ahora, expiraEn }) {
      const insertado = await pool.query(
        `INSERT INTO identidad.idempotencia
           (id, alcance, clave, huella, estado, estado_http, respuesta, creada_en, actualizada_en, expira_en)
         VALUES ($1, $2, $3, $4, 'en_proceso', NULL, NULL, $5, $5, $6)
         ON CONFLICT (alcance, clave) DO NOTHING
         RETURNING id`,
        [id, alcance, clave, huella, ahora, expiraEn],
      );

      if (insertado.rowCount === 1) {
        return { tipo: 'nueva', id };
      }

      const { rows } = await pool.query(
        `SELECT id, huella, estado, estado_http, respuesta, expira_en
           FROM identidad.idempotencia
          WHERE alcance = $1 AND clave = $2`,
        [alcance, clave],
      );
      const fila = mapear(rows[0]);

      if (!fila) {
        return this.reservar({ id, alcance, clave, huella, ahora, expiraEn });
      }

      if (fila.expiraEn.getTime() <= ahora.getTime()) {
        const reemplazado = await pool.query(
          `UPDATE identidad.idempotencia
              SET id = $3, huella = $4, estado = 'en_proceso',
                  estado_http = NULL, respuesta = NULL,
                  creada_en = $5, actualizada_en = $5, expira_en = $6
            WHERE alcance = $1 AND clave = $2 AND expira_en <= $5
          RETURNING id`,
          [alcance, clave, id, huella, ahora, expiraEn],
        );

        if (reemplazado.rowCount === 1) {
          return { tipo: 'nueva', id };
        }
      }

      if (fila.huella !== huella) {
        return { tipo: 'huella_distinta' };
      }

      if (fila.estado === 'completada') {
        return {
          tipo: 'completada',
          estadoHttp: fila.estadoHttp,
          respuesta: fila.respuesta,
        };
      }

      return { tipo: 'en_proceso' };
    },

    async completar({ id, estadoHttp, respuesta, ahora }) {
      await pool.query(
        `UPDATE identidad.idempotencia
            SET estado = 'completada', estado_http = $2, respuesta = $3, actualizada_en = $4
          WHERE id = $1 AND estado = 'en_proceso'`,
        [id, estadoHttp, JSON.stringify(respuesta), ahora],
      );
    },

    async liberar(id) {
      await pool.query(
        `DELETE FROM identidad.idempotencia
          WHERE id = $1 AND estado = 'en_proceso'`,
        [id],
      );
    },
  };
}
