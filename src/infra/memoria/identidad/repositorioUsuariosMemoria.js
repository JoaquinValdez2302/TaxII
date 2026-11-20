import { ErrorDeConflicto } from '../../../dominio/errores.js';

function coincideBusqueda(usuario, buscar) {
  if (!buscar) return true;
  const aguja = buscar.toLowerCase();
  return usuario.email.toLowerCase().includes(aguja) ||
    usuario.nombre.toLowerCase().includes(aguja);
}

function compararColaAdministracion(a, b) {
  const porFecha = new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
  if (porFecha !== 0) return porFecha;
  return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
}

export function crearRepositorioUsuariosMemoria() {
  const porId = new Map();
  const porEmail = new Map();

  return {
    async buscarPorEmailNormalizado(emailNormalizado) {
      return porEmail.get(emailNormalizado) ?? null;
    },

    async buscarPorId(id) {
      return porId.get(id) ?? null;
    },

    async buscarPorIds(ids) {
      return ids.map((id) => porId.get(id)).filter(Boolean);
    },

    /**
     * Réplica en memoria del listado administrativo de PostgreSQL. `includes` compara
     * texto literal, así que `%`, `_` y `\` se buscan como caracteres y no como comodines.
     * El orden replica `creado_en DESC, id DESC` y el total se calcula antes de cortar la
     * página.
     */
    async listarAdministracion({
      rol = null, estado = null, buscar = null, limite, desplazamiento,
    }) {
      const filtrados = [...porId.values()]
        .filter((usuario) => (!rol || usuario.rol === rol) &&
          (!estado || usuario.estado === estado) &&
          coincideBusqueda(usuario, buscar))
        .sort(compararColaAdministracion);

      return {
        usuarios: filtrados.slice(desplazamiento, desplazamiento + limite),
        total: filtrados.length,
      };
    },

    async guardar(usuario) {
      if (porEmail.has(usuario.email)) {
        throw new ErrorDeConflicto('EMAIL_YA_REGISTRADO', 'Ya existe una cuenta con ese email.');
      }
      porId.set(usuario.id, usuario);
      porEmail.set(usuario.email, usuario);
    },

    async actualizarHashContrasena(id, hashContrasena, fecha) {
      const usuario = porId.get(id);
      if (usuario) {
        usuario.hashContrasena = hashContrasena;
        usuario.actualizadoEn = fecha;
      }
    },

    async actualizarEstado(id, estado, fecha) {
      const usuario = porId.get(id);
      if (usuario) {
        usuario.estado = estado;
        usuario.actualizadoEn = fecha;
      }
    },

    cantidad() {
      return porId.size;
    },
  };
}
