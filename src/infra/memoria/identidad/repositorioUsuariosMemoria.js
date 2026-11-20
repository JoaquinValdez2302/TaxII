import { ErrorDeConflicto } from '../../../dominio/errores.js';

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
