import { randomUUID } from 'node:crypto';
import { ErrorDeAutorizacion, ErrorNoEncontrado } from '../../errores.js';
import { ESTADOS_USUARIO, ROLES } from '../../identidad/Usuario.js';
import { Cliente } from '../Cliente.js';
import { normalizarTelefono, validarFechaNacimiento } from '../valores.js';
import {
  asegurarPuedeVerCliente,
  obtenerPerfilRequerido,
  obtenerUsuarioCliente,
} from './comun.js';

export function crearOActualizarPerfil({ repositorioClientes, servicioIdentidad, reloj }) {
  return async function actualizarPerfil({ actor, datos }) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion(
        'USUARIO_NO_ES_CLIENTE',
        'Sólo un pasajero puede administrar un perfil de cliente.',
      );
    }

    const usuario = await servicioIdentidad.obtenerUsuario(actor.id);
    if (!usuario) {
      throw new ErrorNoEncontrado('USUARIO_NO_ENCONTRADO', 'El usuario no existe.');
    }
    if (usuario.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion(
        'USUARIO_NO_ES_CLIENTE',
        'El usuario autenticado no es un cliente.',
      );
    }

    const ahora = reloj.ahora();
    const telefono = normalizarTelefono(datos.telefono);
    const fechaNacimiento = validarFechaNacimiento(datos.fechaNacimiento, ahora);
    const existente = await repositorioClientes.buscarPorUsuarioId(actor.id);

    const perfil = new Cliente({
      id: existente?.id ?? randomUUID(),
      usuarioId: actor.id,
      telefono,
      fechaNacimiento,
      creadoEn: existente?.creadoEn ?? ahora,
      actualizadoEn: ahora,
    });

    const guardado = await repositorioClientes.guardar(perfil);

    return { usuario, perfil: guardado.aPublico() };
  };
}

export function crearObtenerPerfil({ repositorioClientes, servicioIdentidad }) {
  return async function obtenerPerfil({ actor, usuarioId }) {
    const objetivo = usuarioId ?? actor.id;
    asegurarPuedeVerCliente({ actor, usuarioId: objetivo });

    const usuario = await obtenerUsuarioCliente({ servicioIdentidad, usuarioId: objetivo });
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: objetivo,
    });

    return { usuario, perfil: perfil.aPublico() };
  };
}

export function crearObtenerEstadoCuenta({ repositorioClientes, servicioIdentidad }) {
  return async function obtenerEstadoCuenta({ actor, usuarioId }) {
    const objetivo = usuarioId ?? actor.id;
    asegurarPuedeVerCliente({ actor, usuarioId: objetivo });

    const usuario = await obtenerUsuarioCliente({ servicioIdentidad, usuarioId: objetivo });
    const perfil = await repositorioClientes.buscarPorUsuarioId(objetivo);

    return {
      usuarioId: objetivo,
      estado: usuario.estado,
      bloqueado: usuario.estado === ESTADOS_USUARIO.BLOQUEADO,
      perfilExiste: Boolean(perfil),
    };
  };
}
