import { Cliente } from '../../../dominio/clientes/Cliente.js';

function mapear(fila) {
  if (!fila) {
    return null;
  }

  return new Cliente({
    id: fila.id,
    usuarioId: fila.usuario_id,
    telefono: fila.telefono,
    fechaNacimiento: fila.fecha_nacimiento,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

const CAMPOS = `id, usuario_id, telefono,
  to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento,
  creado_en, actualizado_en`;

export function crearRepositorioClientesPg(pool) {
  return {
    async buscarPorUsuarioId(usuarioId) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.perfiles
          WHERE usuario_id = $1`,
        [usuarioId],
      );
      return mapear(rows[0]);
    },

    async buscarPorId(id) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.perfiles
          WHERE id = $1`,
        [id],
      );
      return mapear(rows[0]);
    },

    async guardar(cliente) {
      const { rows } = await pool.query(
        `INSERT INTO clientes.perfiles
           (id, usuario_id, telefono, fecha_nacimiento, creado_en, actualizado_en)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (usuario_id) DO UPDATE
           SET telefono = EXCLUDED.telefono,
               fecha_nacimiento = EXCLUDED.fecha_nacimiento,
               actualizado_en = EXCLUDED.actualizado_en
         RETURNING ${CAMPOS}`,
        [
          cliente.id,
          cliente.usuarioId,
          cliente.telefono,
          cliente.fechaNacimiento,
          cliente.creadoEn,
          cliente.actualizadoEn,
        ],
      );
      return mapear(rows[0]);
    },
  };
}
