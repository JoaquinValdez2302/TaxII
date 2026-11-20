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

/**
 * Construye el patrón de `ILIKE` a partir del texto ya validado por la capa HTTP y el caso
 * de uso. `%`, `_` y `\` se escapan para que se busquen como caracteres literales y no como
 * comodines; la consulta declara `ESCAPE '\'`. Los `%` que agrega esta función son los
 * únicos comodines de la búsqueda.
 */
function patronIlikeLiteral(texto) {
  return `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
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

    /**
     * Listado administrativo de cuentas. Dos consultas parametrizadas —página y total—
     * sobre el esquema propio de M1. El orden es `creado_en DESC` con `id DESC` como
     * desempate estable. `buscar` usa `ILIKE` con el patrón ya escapado y `%` sólo en los
     * extremos; nunca se concatena SQL. El total se calcula aparte para que un cursor más
     * allá del final siga informando la cantidad real de coincidencias.
     */
    async listarAdministracion({
      rol = null, estado = null, buscar = null, limite, desplazamiento,
    }) {
      const patron = buscar ? patronIlikeLiteral(buscar) : null;
      const filtros = [rol, estado, patron];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en
             FROM identidad.usuarios
            WHERE ($1::text IS NULL OR rol = $1)
              AND ($2::text IS NULL OR estado = $2)
              AND ($3::text IS NULL
                OR email ILIKE $3 ESCAPE '\\'
                OR nombre ILIKE $3 ESCAPE '\\')
            ORDER BY creado_en DESC, id DESC
            LIMIT $4 OFFSET $5`,
          [...filtros, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total
             FROM identidad.usuarios
            WHERE ($1::text IS NULL OR rol = $1)
              AND ($2::text IS NULL OR estado = $2)
              AND ($3::text IS NULL
                OR email ILIKE $3 ESCAPE '\\'
                OR nombre ILIKE $3 ESCAPE '\\')`,
          filtros,
        ),
      ]);

      return {
        usuarios: pagina.rows.map(mapear),
        total: conteo.rows[0]?.total ?? 0,
      };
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
