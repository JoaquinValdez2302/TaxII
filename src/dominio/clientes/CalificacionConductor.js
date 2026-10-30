export class CalificacionConductor {
  constructor({
    id,
    clienteId,
    viajeId,
    conductorId,
    puntaje,
    comentario = null,
    creadoEn,
  }) {
    this.id = id;
    this.clienteId = clienteId;
    this.viajeId = viajeId;
    this.conductorId = conductorId;
    this.puntaje = puntaje;
    this.comentario = comentario;
    this.creadoEn = creadoEn;
  }

  aPublico() {
    return {
      id: this.id,
      clienteId: this.clienteId,
      viajeId: this.viajeId,
      conductorId: this.conductorId,
      puntaje: this.puntaje,
      comentario: this.comentario,
      creadoEn: this.creadoEn,
    };
  }
}
