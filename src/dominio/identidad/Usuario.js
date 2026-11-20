export const ROLES = Object.freeze({
  PASAJERO: 'pasajero',
  CHOFER: 'chofer',
  OPERADOR: 'operador',
  ADMINISTRADOR: 'administrador',
});

export const ROLES_VALIDOS = Object.freeze(Object.values(ROLES));
export const ROLES_AUTORREGISTRO = Object.freeze([ROLES.PASAJERO, ROLES.CHOFER]);

export const ESTADOS_USUARIO = Object.freeze({
  ACTIVO: 'activo',
  BLOQUEADO: 'bloqueado',
});

export const ESTADOS_USUARIO_VALIDOS = Object.freeze(Object.values(ESTADOS_USUARIO));

export class Usuario {
  constructor({
    id,
    email,
    nombre,
    rol,
    hashContrasena,
    estado = ESTADOS_USUARIO.ACTIVO,
    creadoEn,
    actualizadoEn,
  }) {
    this.id = id;
    this.email = email;
    this.nombre = nombre;
    this.rol = rol;
    this.hashContrasena = hashContrasena;
    this.estado = estado;
    this.creadoEn = creadoEn;
    this.actualizadoEn = actualizadoEn;
  }

  estaActivo() {
    return this.estado === ESTADOS_USUARIO.ACTIVO;
  }

  esAdministrador() {
    return this.rol === ROLES.ADMINISTRADOR;
  }

  puedeVerA(otroUsuarioId) {
    return this.id === otroUsuarioId || this.esAdministrador();
  }

  aPublico() {
    return {
      id: this.id,
      email: this.email,
      nombre: this.nombre,
      rol: this.rol,
      estado: this.estado,
      creadoEn: this.creadoEn,
    };
  }

  /**
   * Vista de administración de cuentas (`GET /admin/usuarios`). A diferencia de `aPublico()`
   * incluye `actualizadoEn`, que es el dato de auditoría que necesita la pantalla de cuentas.
   * No expone el hash de la contraseña ni ningún otro campo interno.
   */
  aPublicoAdministracion() {
    return {
      id: this.id,
      email: this.email,
      nombre: this.nombre,
      rol: this.rol,
      estado: this.estado,
      creadoEn: this.creadoEn,
      actualizadoEn: this.actualizadoEn,
    };
  }
}
