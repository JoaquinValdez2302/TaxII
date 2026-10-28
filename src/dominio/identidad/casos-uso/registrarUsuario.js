import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto, ErrorDeValidacion } from '../../errores.js';
import { ROLES_AUTORREGISTRO, Usuario } from '../Usuario.js';
import { normalizarEmail, validarContrasena, validarNombre } from '../valores.js';

export function crearRegistrarUsuario({ repositorioUsuarios, hasher, reloj }) {
  return async function registrarUsuario({ email, nombre, contrasena, rol }) {
    if (!ROLES_AUTORREGISTRO.includes(rol)) {
      throw new ErrorDeValidacion(
        'ROL_NO_PERMITIDO',
        'Sólo es posible registrarse como pasajero o chofer.',
        [{ campo: 'rol', mensaje: `Valores permitidos: ${ROLES_AUTORREGISTRO.join(', ')}.` }],
      );
    }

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
  };
}
