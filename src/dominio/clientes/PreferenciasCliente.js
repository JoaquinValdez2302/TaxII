export class PreferenciasCliente {
  constructor({
    clienteId,
    tipoVehiculo = 'cualquiera',
    canalComunicacion = 'email',
    requiereAccesibilidad = false,
    detalleAccesibilidad = null,
    actualizadoEn = null,
  }) {
    this.clienteId = clienteId;
    this.tipoVehiculo = tipoVehiculo;
    this.canalComunicacion = canalComunicacion;
    this.requiereAccesibilidad = requiereAccesibilidad;
    this.detalleAccesibilidad = detalleAccesibilidad;
    this.actualizadoEn = actualizadoEn;
  }

  static predeterminadas(clienteId) {
    return new PreferenciasCliente({ clienteId });
  }

  aPublico() {
    return {
      clienteId: this.clienteId,
      tipoVehiculo: this.tipoVehiculo,
      canalComunicacion: this.canalComunicacion,
      requiereAccesibilidad: this.requiereAccesibilidad,
      detalleAccesibilidad: this.detalleAccesibilidad,
      actualizadoEn: this.actualizadoEn,
    };
  }
}
