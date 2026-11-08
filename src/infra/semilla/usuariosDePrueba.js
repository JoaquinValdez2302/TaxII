import { randomUUID } from 'node:crypto';
import { Usuario } from '../../dominio/identidad/Usuario.js';

/**
 * Única fuente de verdad de los usuarios de prueba. Vive fuera de `infra/db` porque la
 * siembra no es exclusiva de PostgreSQL: con `PERSISTENCIA=memoria` el sistema tiene que
 * poder arrancar con estos usuarios y sin ninguna tecnología externa instalada.
 *
 * `src/infra/db/semilla.js` reexporta esta lista y conserva su versión SQL, que es la que
 * usan `npm run setup` y `npm run seed` contra una base real.
 */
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

/**
 * Siembra los usuarios de prueba a través del puerto `RepositorioUsuarios`, así que funciona
 * igual con el adaptador en memoria y con el de PostgreSQL.
 *
 * Es idempotente: si el email ya existe no lo toca, de modo que llamarla dos veces no falla
 * ni pisa una contraseña que alguien haya cambiado durante la sesión.
 *
 * @returns {Promise<{sembrados: number, existentes: number}>}
 */
export async function sembrarUsuariosEnRepositorio({ repositorioUsuarios, hasher, reloj }) {
  let sembrados = 0;
  let existentes = 0;

  for (const semilla of USUARIOS_DE_PRUEBA) {
    const email = semilla.email.trim().toLowerCase();

    if (await repositorioUsuarios.buscarPorEmailNormalizado(email)) {
      existentes += 1;
      continue;
    }

    const ahora = reloj.ahora();
    await repositorioUsuarios.guardar(new Usuario({
      id: randomUUID(),
      email,
      nombre: semilla.nombre,
      rol: semilla.rol,
      hashContrasena: await hasher.hashear(semilla.contrasena),
      estado: 'activo',
      creadoEn: ahora,
      actualizadoEn: ahora,
    }));
    sembrados += 1;
  }

  return { sembrados, existentes };
}
