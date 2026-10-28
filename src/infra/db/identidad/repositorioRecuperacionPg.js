function mapear(fila) {
  if (!fila) {
    return null;
  }

  return {
    id: fila.id,
    usuarioId: fila.usuario_id,
    hashToken: fila.token_hash,
    expiraEn: fila.expira_en,
    usadoEn: fila.usado_en,
  };
}

export function crearRepositorioRecuperacionPg(pool) {
  return {
    async crear(token) {
      await pool.query(
        `INSERT INTO identidad.tokens_recuperacion
           (id, usuario_id, token_hash, expira_en, usado_en)
         VALUES ($1, $2, $3, $4, $5)`,
        [token.id, token.usuarioId, token.hashToken, token.expiraEn, token.usadoEn],
      );
    },

    async buscarPorHash(hashToken) {
      const { rows } = await pool.query(
        `SELECT id, usuario_id, token_hash, expira_en, usado_en
           FROM identidad.tokens_recuperacion
          WHERE token_hash = $1`,
        [hashToken],
      );
      return mapear(rows[0]);
    },

    async invalidarPendientesDeUsuario(usuarioId, fecha) {
      await pool.query(
        `UPDATE identidad.tokens_recuperacion
            SET usado_en = $2
          WHERE usuario_id = $1 AND usado_en IS NULL`,
        [usuarioId, fecha],
      );
    },

    async consumir(id, fecha) {
      const resultado = await pool.query(
        `UPDATE identidad.tokens_recuperacion
            SET usado_en = $2
          WHERE id = $1 AND usado_en IS NULL
        RETURNING id`,
        [id, fecha],
      );
      return resultado.rowCount === 1;
    },
  };
}
