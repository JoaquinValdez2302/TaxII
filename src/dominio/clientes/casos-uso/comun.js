import { ErrorDeAutorizacion, ErrorNoEncontrado } from '../../errores.js';
import { ROLES } from '../../identidad/Usuario.js';

export function asegurarPuedeVerCliente({ actor, usuarioId }) {
  const esPropio = actor.id === usuarioId;
  const esOperador = actor.rol === ROLES.OPERADOR || actor.rol === ROLES.ADMINISTRADOR;

  if (!esPropio && !esOperador) {
    throw new ErrorDeAutorizacion(
      'NO_PUEDE_VER_CLIENTE',
      'No tiene permiso para consultar ese cliente.',
    );
  }
}

export async function obtenerUsuarioCliente({ servicioIdentidad, usuarioId }) {
  const usuario = await servicioIdentidad.obtenerUsuario(usuarioId);
  if (!usuario || usuario.rol !== ROLES.PASAJERO) {
    throw new ErrorNoEncontrado('CLIENTE_NO_ENCONTRADO', 'El cliente no existe.');
  }
  return usuario;
}

export async function obtenerPerfilRequerido({ repositorioClientes, usuarioId }) {
  const perfil = await repositorioClientes.buscarPorUsuarioId(usuarioId);
  if (!perfil) {
    throw new ErrorNoEncontrado('PERFIL_NO_ENCONTRADO', 'El perfil del cliente no existe.');
  }
  return perfil;
}
