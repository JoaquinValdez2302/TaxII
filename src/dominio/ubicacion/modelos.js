export class Posicion {
  constructor({
    conductorUsuarioId,
    latitud,
    longitud,
    exactitudM = null,
    rumbo = null,
    geohash,
    registradaEn,
    recibidaEn,
  }) {
    this.conductorUsuarioId = conductorUsuarioId;
    this.latitud = latitud;
    this.longitud = longitud;
    this.exactitudM = exactitudM;
    this.rumbo = rumbo;
    this.geohash = geohash;
    this.registradaEn = registradaEn;
    this.recibidaEn = recibidaEn;
  }

  aPublico() {
    return {
      conductorUsuarioId: this.conductorUsuarioId,
      latitud: this.latitud,
      longitud: this.longitud,
      exactitudMetros: this.exactitudM,
      rumbo: this.rumbo,
      registradaEn: this.registradaEn,
      recibidaEn: this.recibidaEn,
    };
  }
}

export class ConductorCercano {
  constructor({
    conductorUsuarioId,
    vehiculoId,
    tipo,
    plazas,
    accesible,
    distanciaMetros,
    etaSegundos,
  }) {
    this.conductorUsuarioId = conductorUsuarioId;
    this.vehiculoId = vehiculoId;
    this.tipo = tipo;
    this.plazas = plazas;
    this.accesible = accesible;
    this.distanciaMetros = distanciaMetros;
    this.etaSegundos = etaSegundos;
  }

  aPublico() {
    return {
      conductorUsuarioId: this.conductorUsuarioId,
      vehiculoId: this.vehiculoId,
      tipo: this.tipo,
      plazas: this.plazas,
      accesible: this.accesible,
      distanciaMetros: this.distanciaMetros,
      etaSegundos: this.etaSegundos,
    };
  }
}
