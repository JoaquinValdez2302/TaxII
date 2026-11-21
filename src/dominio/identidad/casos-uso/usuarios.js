import {
  ErrorDeAutorizacion,
  ErrorDeConflicto,
  ErrorNoEncontrado,
  ErrorDeValidacion,
} from '../../errores.js';
import { ESTADOS_USUARIO_VALIDOS, ROLES, ROLES_VALIDOS } from '../Usuario.js';
import { desplazamientoDeCursor, limiteDePagina } from '../../paginacion.js';
import { altaDeCuenta } from './comun.js';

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

/**
 * Listado administrativo de cuentas (`GET /admin/usuarios`). Es una lectura del esquema
 * propio de M1: filtra por rol, estado y texto, pagina por desplazamiento y devuelve el
 * total de coincidencias, no sólo la página. El actor debe ser administrador también fuera
 * de HTTP; el middleware ya responde `403 ROL_INSUFICIENTE` antes de llegar acá.
 *
 * `buscar` se compara como texto literal (`%`, `_` y `\` no son comodines) y un valor vacío
 * o sólo con espacios equivale a no filtrar. La proyección usa la vista de administración
 * del `Usuario`, que no incluye el hash de la contraseña.
 */
export function crearListarUsuariosAdministracion({ repositorioUsuarios }) {
  return async function listarUsuariosAdministracion({
    actor, rol, estado, buscar, limite, cursor,
  }) {
    if (actor.rol !== ROLES.ADMINISTRADOR) {
      throw new ErrorDeAutorizacion(
        'SOLO_ADMINISTRADOR',
        'Sólo un administrador puede consultar las cuentas.',
      );
    }

    if (rol !== undefined && rol !== null && !ROLES_VALIDOS.includes(rol)) {
      throw new ErrorDeValidacion('DATOS_INVALIDOS', 'El rol no es válido.', [
        { campo: 'rol', mensaje: `Valores permitidos: ${ROLES_VALIDOS.join(', ')}.` },
      ]);
    }

    if (estado !== undefined && estado !== null && !ESTADOS_USUARIO_VALIDOS.includes(estado)) {
      throw new ErrorDeValidacion('DATOS_INVALIDOS', 'El estado no es válido.', [
        {
          campo: 'estado',
          mensaje: `Valores permitidos: ${ESTADOS_USUARIO_VALIDOS.join(', ')}.`,
        },
      ]);
    }

    const limiteNumerico = limiteDePagina(limite);
    const desplazamiento = desplazamientoDeCursor(cursor);
    const busqueda = typeof buscar === 'string' ? buscar.trim() : '';

    const { usuarios, total } = await repositorioUsuarios.listarAdministracion({
      rol: rol ?? null,
      estado: estado ?? null,
      buscar: busqueda === '' ? null : busqueda,
      limite: limiteNumerico,
      desplazamiento,
    });

    return {
      usuarios: usuarios.map((usuario) => usuario.aPublicoAdministracion()),
      siguienteCursor:
        desplazamiento + limiteNumerico < total
          ? String(desplazamiento + limiteNumerico)
          : null,
      total,
    };
  };
}
/**
 * Alta administrativa de cuentas (`POST /admin/usuarios`). Es la única vía para crear
 * cuentas con rol `operador` o `administrador`: el registro público sólo admite los roles
 * de autorregistro, y abrirlo a todos los roles convertiría el alta en una escalada de
 * privilegios al alcance de cualquiera.
 *
 * La autorización se comprueba también acá y no sólo en el middleware, por la misma razón
 * que en el resto de los casos administrativos: el caso de uso se puede invocar fuera de
 * HTTP, y la defensa que se evalúa es la del servidor, no la de la ruta.
 *
 * El primer administrador de una base vacía no puede salir de acá, porque esta operación
 * exige uno previo. Para ese arranque en frío está `npm run crear-usuario`, que escribe por
 * el mismo puerto `RepositorioUsuarios` sin exponer nada por HTTP.
 */
export function crearAltaDeUsuario({ repositorioUsuarios, hasher, reloj }) {
  return async function altaDeUsuario({ actor, email, nombre, contrasena, rol }) {
    if (actor.rol !== ROLES.ADMINISTRADOR) {
      throw new ErrorDeAutorizacion(
        'SOLO_ADMINISTRADOR',
        'Sólo un administrador puede crear cuentas.',
      );
    }

    if (!ROLES_VALIDOS.includes(rol)) {
      throw new ErrorDeValidacion('DATOS_INVALIDOS', 'El rol no es válido.', [
        { campo: 'rol', mensaje: `Valores permitidos: ${ROLES_VALIDOS.join(', ')}.` },
      ]);
    }

    return altaDeCuenta(
      { repositorioUsuarios, hasher, reloj },
      { email, nombre, contrasena, rol },
    );
  };
}
