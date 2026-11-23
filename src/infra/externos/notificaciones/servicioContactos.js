import { ROLES } from '../../../dominio/identidad/Usuario.js';

/**
 * Servicio de contactos de M8 (ADR 13, decisión 1), armado sobre puertos existentes: la
 * identidad aporta email, nombre, rol y estado; el perfil del cliente o del conductor aporta
 * el teléfono; y las preferencias del cliente, el canal de comunicación. No hay joins entre
 * esquemas: cada dato viene de su módulo dueño.
 *
 * Los repositorios son opcionales para tolerar una composición parcial: sin perfil se
 * devuelve el contacto con email únicamente y `canalPreferido: 'email'`.
 */
export function crearServicioContactos({
  servicioIdentidad,
  repositorioClientes = null,
  repositorioPreferencias = null,
  repositorioConductores = null,
}) {
  async function armarContacto(usuario) {
    const base = {
      usuarioId: usuario.id,
      email: usuario.email,
      telefono: null,
      nombre: usuario.nombre,
      rol: usuario.rol,
      estado: usuario.estado,
      canalPreferido: 'email',
    };

    if (usuario.rol === ROLES.PASAJERO) {
      const perfil = repositorioClientes
        ? await repositorioClientes.buscarPorUsuarioId(usuario.id)
        : null;
      const preferencias = perfil && repositorioPreferencias
        ? await repositorioPreferencias.buscarPorCliente(perfil.id)
        : null;
      return {
        ...base,
        telefono: perfil?.telefono ?? null,
        canalPreferido: preferencias?.canalComunicacion ?? 'email',
      };
    }

    if (usuario.rol === ROLES.CHOFER) {
      const perfil = repositorioConductores
        ? await repositorioConductores.buscarPerfilPorUsuario(usuario.id)
        : null;
      return { ...base, telefono: perfil?.telefono ?? null };
    }

    // Operadores, administradores y cualquier otro rol: sólo email, canal preferido email.
    return base;
  }

  return {
    async obtenerContacto(usuarioId) {
      const usuario = await servicioIdentidad.obtenerUsuario(usuarioId);
      if (!usuario) {
        return null;
      }
      return armarContacto(usuario);
    },

    async obtenerContactos(usuarioIds = []) {
      const usuarios = await servicioIdentidad.obtenerUsuarios([...new Set(usuarioIds)]);
      const contactos = [];
      for (const usuario of usuarios) {
        contactos.push(await armarContacto(usuario));
      }
      return contactos;
    },
  };
}
