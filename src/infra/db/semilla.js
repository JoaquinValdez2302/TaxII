import { randomUUID } from 'node:crypto';

export const USUARIOS_DE_PRUEBA = Object.freeze([
  {
    email: 'admin@taxii.test',
    nombre: 'Administrador TaxII',
    rol: 'administrador',
    contrasena: 'Admin123!',
  },
  {
    email: 'operator@taxii.test',
    nombre: 'Operador TaxII',
    rol: 'operador',
    contrasena: 'Operator123!',
  },
  {
    email: 'passenger1@taxii.test',
    nombre: 'Pasajero Uno',
    rol: 'pasajero',
    contrasena: 'Passenger123!',
  },
  {
    email: 'passenger2@taxii.test',
    nombre: 'Pasajero Dos',
    rol: 'pasajero',
    contrasena: 'Passenger456!',
  },
  {
    email: 'driver1@taxii.test',
    nombre: 'Chofer Uno',
    rol: 'chofer',
    contrasena: 'Driver123!',
  },
  {
    email: 'driver2@taxii.test',
    nombre: 'Chofer Dos',
    rol: 'chofer',
    contrasena: 'Driver456!',
  },
]);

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
