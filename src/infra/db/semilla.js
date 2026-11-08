import { randomUUID } from 'node:crypto';
import { USUARIOS_DE_PRUEBA } from '../semilla/usuariosDePrueba.js';

/**
 * La lista de usuarios de prueba vive en `src/infra/semilla/usuariosDePrueba.js`, que no
 * depende de PostgreSQL, para que la siembra también funcione con `PERSISTENCIA=memoria`.
 * Acá queda la versión SQL, que es la que usan `npm run setup` y `npm run seed`: hace upsert
 * por email y restablece la contraseña a la de la semilla, que es lo que se espera de un
 * comando explícito contra una base de desarrollo.
 */
export { USUARIOS_DE_PRUEBA };

export async function sembrarUsuarios(pool, hasher) {
  for (const usuario of USUARIOS_DE_PRUEBA) {
    const hash = await hasher.hashear(usuario.contrasena);

    await pool.query(
      `INSERT INTO identidad.usuarios
         (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, 'activo', now(), now())
       ON CONFLICT (email) DO UPDATE
         SET nombre = EXCLUDED.nombre,
             rol = EXCLUDED.rol,
             hash_contrasena = EXCLUDED.hash_contrasena,
             estado = 'activo',
             actualizado_en = now()`,
      [randomUUID(), usuario.email, usuario.nombre, usuario.rol, hash],
    );
  }

  return USUARIOS_DE_PRUEBA.length;
}
