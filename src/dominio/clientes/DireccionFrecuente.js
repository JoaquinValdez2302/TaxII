export class DireccionFrecuente {
  constructor({
    id,
    clienteId,
    etiqueta,
    direccion,
    tipo = 'ambos',
    latitud = null,
    longitud = null,
    favorita = false,
    ultimoUsoEn = null,
    creadoEn,
    actualizadoEn,
  }) {
    this.id = id;
    this.clienteId = clienteId;
    this.etiqueta = etiqueta;
    this.direccion = direccion;
    this.tipo = tipo;
    this.latitud = latitud;
    this.longitud = longitud;
    this.favorita = favorita;
    this.ultimoUsoEn = ultimoUsoEn;
    this.creadoEn = creadoEn;
    this.actualizadoEn = actualizadoEn;
  }

  aPublico() {
    return {
      id: this.id,
      clienteId: this.clienteId,
      etiqueta: this.etiqueta,
      direccion: this.direccion,
      tipo: this.tipo,
      latitud: this.latitud,
      longitud: this.longitud,
      favorita: this.favorita,
      ultimoUsoEn: this.ultimoUsoEn,
      creadoEn: this.creadoEn,
      actualizadoEn: this.actualizadoEn,
    };
  }
}
