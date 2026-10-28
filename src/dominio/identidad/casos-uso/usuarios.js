import {
  ErrorDeAutorizacion,
  ErrorDeConflicto,
  ErrorNoEncontrado,
} from '../../errores.js';
import { ESTADOS_USUARIO_VALIDOS, ROLES } from '../Usuario.js';

export function crearObtenerUsuario({ repositorioUsuarios }) {
  return async function obtenerUsuario({ actor, usuarioId }) {
    if (!actor.puedeVerA(usuarioId)) {
      throw new ErrorDeAutorizacion(
        'NO_PUEDE_VER_USUARIO',
        'No tiene permiso para consultar ese usuario.',
      );
    }

    const usuario = await repositorioUsuarios.buscarPorId(usuarioId);
    if (!usuario) {
      throw new ErrorNoEncontrado('USUARIO_NO_ENCONTRADO', 'El usuario no existe.');
    }

    return usuario.aPublico();
  };
}

export function crearCambiarEstadoUsuario({
  repositorioUsuarios,
  repositorioSesiones,
  reloj,
}) {
  return async function cambiarEstadoUsuario({ actor, usuarioId, estado }) {
    if (actor.rol !== ROLES.ADMINISTRADOR) {
      throw new ErrorDeAutorizacion(
        'SOLO_ADMINISTRADOR',
        'Sólo un administrador puede cambiar el estado de una cuenta.',
      );
    }

    if (!ESTADOS_USUARIO_VALIDOS.includes(estado)) {
      throw new ErrorDeConflicto('ESTADO_INVALIDO', 'El estado solicitado no es válido.');
    }

    if (actor.id === usuarioId) {
      throw new ErrorDeConflicto(
        'NO_PUEDE_BLOQUEARSE_A_SI_MISMO',
        'Un administrador no puede cambiar su propio estado.',
      );
    }

    const usuario = await repositorioUsuarios.buscarPorId(usuarioId);
    if (!usuario) {
      throw new ErrorNoEncontrado('USUARIO_NO_ENCONTRADO', 'El usuario no existe.');
    }

    await repositorioUsuarios.actualizarEstado(usuarioId, estado, reloj.ahora());

    if (estado === 'bloqueado') {
      await repositorioSesiones.revocarTodasDeUsuario(usuarioId, reloj.ahora());
    }

    return { ...usuario.aPublico(), estado };
  };
}
