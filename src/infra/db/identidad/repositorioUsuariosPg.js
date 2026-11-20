import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { Usuario } from '../../../dominio/identidad/Usuario.js';

function mapear(fila) {
  if (!fila) {
    return null;
  }

  return new Usuario({
    id: fila.id,
    email: fila.email,
    nombre: fila.nombre,
    rol: fila.rol,
    hashContrasena: fila.hash_contrasena,
    estado: fila.estado,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

export function crearRepositorioUsuariosPg(pool) {
  return {
    async buscarPorEmailNormalizado(emailNormalizado) {
      const { rows } = await pool.query(
        `SELECT id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en
           FROM identidad.usuarios
          WHERE email = $1`,
        [emailNormalizado],
      );
      return mapear(rows[0]);
    },

    async buscarPorId(id) {
      const { rows } = await pool.query(
        `SELECT id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en
           FROM identidad.usuarios
          WHERE id = $1`,
        [id],
      );
      return mapear(rows[0]);
    },

    async buscarPorIds(ids) {
      if (!ids?.length) return [];
      const { rows } = await pool.query(
        `SELECT id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en
           FROM identidad.usuarios
          WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      return rows.map(mapear);
    },

    async guardar(usuario) {
      try {
        await pool.query(
          `INSERT INTO identidad.usuarios
             (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            usuario.id,
            usuario.email,
            usuario.nombre,
            usuario.rol,
            usuario.hashContrasena,
            usuario.estado,
            usuario.creadoEn,
            usuario.actualizadoEn,
          ],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto('EMAIL_YA_REGISTRADO', 'Ya existe una cuenta con ese email.');
        }
        throw error;
      }
    },

    async actualizarHashContrasena(id, hashContrasena, fecha) {
      await pool.query(
        `UPDATE identidad.usuarios
            SET hash_contrasena = $2, actualizado_en = $3
          WHERE id = $1`,
        [id, hashContrasena, fecha],
      );
    },

    async actualizarEstado(id, estado, fecha) {
      await pool.query(
        `UPDATE identidad.usuarios
            SET estado = $2, actualizado_en = $3
          WHERE id = $1`,
        [id, estado, fecha],
      );
    },
  };
}
