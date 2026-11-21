import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../errores.js';
import { Usuario } from '../Usuario.js';
import { normalizarEmail, validarContrasena, validarNombre } from '../valores.js';

/**
 * Parte común del alta de una cuenta, compartida por el registro público
 * (`POST /auth/registro`) y el alta administrativa (`POST /admin/usuarios`).
 *
 * Lo que deliberadamente NO está acá es la política de roles, que es lo único que distingue
 * a las dos operaciones: el registro público sólo admite `ROLES_AUTORREGISTRO`, y el alta
 * administrativa admite cualquier rol pero exige un administrador autenticado. Cada caso de
 * uso resuelve eso antes de llamar, para que la regla quede a la vista en su propio archivo
 * y no escondida detrás de un parámetro.
 *
 * El orden de las comprobaciones importa y se conserva tal como estaba en el registro:
 * primero la forma de los datos y recién después la consulta por email repetido, de modo que
 * un cuerpo inválido nunca llegue a tocar el repositorio.
 */
export async function altaDeCuenta(
  { repositorioUsuarios, hasher, reloj },
  { email, nombre, contrasena, rol },
) {
  const emailNormalizado = normalizarEmail(email);
  const nombreLimpio = validarNombre(nombre);
  validarContrasena(contrasena);

  const existente = await repositorioUsuarios.buscarPorEmailNormalizado(emailNormalizado);
  if (existente) {
    throw new ErrorDeConflicto('EMAIL_YA_REGISTRADO', 'Ya existe una cuenta con ese email.');
  }

  const ahora = reloj.ahora();
  const usuario = new Usuario({
    id: randomUUID(),
    email: emailNormalizado,
    nombre: nombreLimpio,
    rol,
    hashContrasena: await hasher.hashear(contrasena),
    estado: 'activo',
    creadoEn: ahora,
    actualizadoEn: ahora,
  });

  await repositorioUsuarios.guardar(usuario);

  return usuario.aPublico();
}
