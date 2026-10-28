function mapear(fila) {
  if (!fila) {
    return null;
  }

  return {
    id: fila.id,
    usuarioId: fila.usuario_id,
    hashRefresco: fila.refresh_hash,
    expiraEn: fila.expira_en,
    creadaEn: fila.creada_en,
    revocadaEn: fila.revocada_en,
  };
}

export function crearRepositorioSesionesPg(pool) {
  return {
    async crear(sesion) {
      await pool.query(
        `INSERT INTO identidad.sesiones
           (id, usuario_id, refresh_hash, expira_en, creada_en, revocada_en)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          sesion.id,
          sesion.usuarioId,
          sesion.hashRefresco,
          sesion.expiraEn,
          sesion.creadaEn,
          sesion.revocadaEn,
        ],
      );
    },

    async buscarActivaPorId(id, ahora) {
      const { rows } = await pool.query(
        `SELECT id, usuario_id, refresh_hash, expira_en, creada_en, revocada_en
           FROM identidad.sesiones
          WHERE id = $1
            AND revocada_en IS NULL
            AND expira_en > $2`,
        [id, ahora],
      );
      return mapear(rows[0]);
    },

    async buscarActivaPorHash(hashRefresco, ahora) {
      const { rows } = await pool.query(
        `SELECT id, usuario_id, refresh_hash, expira_en, creada_en, revocada_en
           FROM identidad.sesiones
          WHERE refresh_hash = $1
            AND revocada_en IS NULL
            AND expira_en > $2`,
        [hashRefresco, ahora],
      );
      return mapear(rows[0]);
    },

    async rotar(id, hashAnterior, hashNuevo, nuevaExpiracion, ahora) {
      const { rows } = await pool.query(
        `UPDATE identidad.sesiones
            SET refresh_hash = $3, expira_en = $4
          WHERE id = $1
            AND refresh_hash = $2
            AND revocada_en IS NULL
            AND expira_en > $5
        RETURNING id, usuario_id, refresh_hash, expira_en, creada_en, revocada_en`,
        [id, hashAnterior, hashNuevo, nuevaExpiracion, ahora],
      );
      return mapear(rows[0]);
    },

    async revocar(id, fecha) {
      await pool.query(
        `UPDATE identidad.sesiones
            SET revocada_en = $2
          WHERE id = $1 AND revocada_en IS NULL`,
        [id, fecha],
      );
    },

    async revocarTodasDeUsuario(usuarioId, fecha) {
      const resultado = await pool.query(
        `UPDATE identidad.sesiones
            SET revocada_en = $2
          WHERE usuario_id = $1 AND revocada_en IS NULL`,
        [usuarioId, fecha],
      );
      return resultado.rowCount;
    },
  };
}
