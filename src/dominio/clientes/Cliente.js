export class Cliente {
  constructor({
    id,
    usuarioId,
    telefono = null,
    fechaNacimiento = null,
    creadoEn,
    actualizadoEn,
  }) {
    this.id = id;
    this.usuarioId = usuarioId;
    this.telefono = telefono;
    this.fechaNacimiento = fechaNacimiento;
    this.creadoEn = creadoEn;
    this.actualizadoEn = actualizadoEn;
  }

  aPublico() {
    return {
      id: this.id,
      usuarioId: this.usuarioId,
      telefono: this.telefono,
      fechaNacimiento: this.fechaNacimiento,
      creadoEn: this.creadoEn,
      actualizadoEn: this.actualizadoEn,
    };
  }
}
