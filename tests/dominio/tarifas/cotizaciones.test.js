import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };
const PASAJERO = 'pasajero-tarifas-1';
const ADMINISTRADOR = { id: 'admin-tarifas-1', rol: 'administrador' };
const CHOFER = { id: 'chofer-tarifas-1', rol: 'chofer' };

const DATOS_VIAJE = {
  origen: ORIGEN,
  destino: DESTINO,
  tipoVehiculo: 'auto',
  plazas: 1,
  accesible: false,
};

const NUEVOS_PARAMETROS = {
  moneda: 'USD',
  viaje: { base: 10, porKm: 2.5, porMinuto: 0.25 },
  cargoCancelacion: { base: 3, porKm: 0.1, maximo: 40 },
  comisionPct: 15,
};

function relojControlable(inicio = new Date('2026-11-21T12:00:00.000Z')) {
  let actual = inicio;
  return {
    ahora: () => actual,
    avanzar: (ms) => {
      actual = new Date(actual.getTime() + ms);
      return actual;
    },
  };
}

function mapasFijos(distanciaMetros = 1_500, duracionSegundos = 300) {
  return {
    async estimarRuta() {
      return { distanciaMetros, duracionSegundos };
    },
  };
}

function armar({ parametrosIniciales, servicioMapas = mapasFijos(), ttlMs = 600_000 } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioTarifasMemoria({ parametrosIniciales });
  const servicio = crearServicioTarifas({
    repositorio,
    servicioMapas,
    reloj,
    cotizacionTtlMs: ttlMs,
  });
  return { servicio, repositorio, reloj };
}

async function cotizar(servicio, datos = DATOS_VIAJE, usuarioId = PASAJERO) {
  const { cotizacion } = await servicio.calcularCotizacion({ usuarioId, datos });
  return cotizacion;
}

test('la versión inicial reproduce los importes históricos en centavos', async () => {
  const { servicio, repositorio } = armar();

  const { parametros } = await servicio.obtenerParametros();
  assert.equal(parametros.version, 1);
  assert.equal(parametros.moneda, 'ARS');
  assert.equal(parametros.comisionPct, 20);
  assert.deepEqual(parametros.cargoCancelacion, { base: 500, porKm: 50, maximo: 3000 });
  assert.deepEqual(parametros.viaje, { base: 800, minimo: 800, porKm: 300, porMinuto: 50 });
  assert.equal(parametros.vigenteHasta, null);

  // La entidad interna sigue en centavos: no se redondea al persistir.
  const vigentes = await repositorio.obtenerVigentes();
  assert.equal(vigentes.viajeBaseCentavos, 80_000);
  assert.equal(vigentes.cargoCancelacionBaseCentavos, 50_000);
});

test('RF-7.1: la cotización aplica base, distancia y tiempo, y se persiste con TTL', async () => {
  const { servicio, repositorio, reloj } = armar({ ttlMs: 60_000 });

  const cotizacion = await cotizar(servicio);

  // 800 + 300 * 1,5 km + 50 * 5 min = 800 + 450 + 250 = 1500.
  assert.equal(cotizacion.importe, 1500);
  assert.equal(cotizacion.moneda, 'ARS');
  assert.equal(cotizacion.reglaReparto, 'partes_iguales');
  assert.equal(cotizacion.versionParametros, 1);
  assert.equal(cotizacion.desglose.base, 800);
  assert.equal(cotizacion.desglose.porDistancia, 450);
  assert.equal(cotizacion.desglose.porTiempo, 250);
  assert.equal(cotizacion.desglose.subtotal, 1500);
  assert.equal(cotizacion.desglose.minimo, 800);
  assert.equal(cotizacion.desglose.total, 1500);
  assert.equal(cotizacion.desglose.kilometros, 1.5);
  assert.equal(cotizacion.desglose.minutos, 5);
  assert.equal(
    new Date(cotizacion.expiraEn).getTime(),
    reloj.ahora().getTime() + 60_000,
  );

  const guardada = await repositorio.buscarCotizacion(cotizacion.id);
  assert.ok(guardada);
  assert.equal(guardada.usuarioId, PASAJERO);
  assert.equal(guardada.totalCentavos, 150_000);
  assert.equal(guardada.versionParametros, 1);
  assert.equal(guardada.desglose.totalCentavos, 150_000);
});

test('la tarifa base es el mínimo aunque el recorrido sea nulo', async () => {
  const { servicio } = armar({ servicioMapas: mapasFijos(0, 0) });

  const cotizacion = await cotizar(servicio);
  assert.equal(cotizacion.importe, 800);
  assert.equal(cotizacion.desglose.porDistancia, 0);
  assert.equal(cotizacion.desglose.porTiempo, 0);
  assert.equal(cotizacion.desglose.total, 800);
});

test('cada término se redondea una sola vez al centavo', async () => {
  const { servicio } = armar({
    parametrosIniciales: {
      viajeBaseCentavos: 1_000,
      viajePorKmCentavos: 333,
      viajePorMinutoCentavos: 7,
    },
    servicioMapas: mapasFijos(1_234, 456),
  });

  const cotizacion = await cotizar(servicio);

  // 10,00 + round(3,33 * 1,234) + round(0,07 * 7,6)
  //     = 10,00 + 4,11 + 0,53 = 14,64.
  assert.equal(cotizacion.importe, 14.64);
  assert.equal(cotizacion.desglose.porDistancia, 4.11);
  assert.equal(cotizacion.desglose.porTiempo, 0.53);
  assert.equal(cotizacion.desglose.total, 14.64);
});

test('la cotización vence y la lectura marca expirada', async () => {
  const { servicio, reloj } = armar({ ttlMs: 60_000 });
  const cotizacion = await cotizar(servicio);

  const vigente = await servicio.obtenerCotizacion({
    actor: { id: PASAJERO, rol: 'pasajero' },
    cotizacionId: cotizacion.id,
  });
  assert.equal(vigente.cotizacion.expirada, false);

  reloj.avanzar(60_001);
  const vencida = await servicio.obtenerCotizacion({
    actor: { id: PASAJERO, rol: 'pasajero' },
    cotizacionId: cotizacion.id,
  });
  assert.equal(vencida.cotizacion.expirada, true);
});

test('sólo un administrador reemplaza parámetros y la versión anterior queda cerrada', async () => {
  const { servicio, repositorio } = armar();

  await assert.rejects(
    () => servicio.reemplazarParametros({ actor: CHOFER, datos: NUEVOS_PARAMETROS }),
    (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
  );

  const antes = await repositorio.obtenerVigentes();
  assert.equal(antes.version, 1);
  const { parametros } = await servicio.reemplazarParametros({
    actor: ADMINISTRADOR,
    datos: NUEVOS_PARAMETROS,
  });

  assert.equal(parametros.version, 2);
  assert.equal(parametros.moneda, 'USD');
  assert.equal(parametros.comisionPct, 15);
  assert.deepEqual(parametros.viaje, { base: 10, minimo: 10, porKm: 2.5, porMinuto: 0.25 });
  assert.equal(parametros.creadoPor, ADMINISTRADOR.id);

  const despues = await repositorio.obtenerVigentes();
  assert.equal(despues.version, 2);

  // La cotización posterior usa la versión nueva: 10 + 2,5 * 1 km + 0,25 * 10 min.
  const cotizacion = await cotizar(servicio, DATOS_VIAJE);
  assert.equal(cotizacion.versionParametros, 2);
  assert.equal(cotizacion.importe, 15);
});

test('una cotización sólo la puede leer su dueño', async () => {
  const { servicio } = armar();
  const cotizacion = await cotizar(servicio);

  await assert.rejects(
    () => servicio.obtenerCotizacion({
      actor: { id: 'otro-pasajero', rol: 'pasajero' },
      cotizacionId: cotizacion.id,
    }),
    (error) => error.codigo === 'COTIZACION_AJENA' && error.estadoHttp === 403,
  );

  await assert.rejects(
    () => servicio.obtenerCotizacion({
      actor: { id: PASAJERO, rol: 'pasajero' },
      cotizacionId: randomUUID(),
    }),
    (error) => error.codigo === 'COTIZACION_NO_ENCONTRADA' && error.estadoHttp === 404,
  );

  await assert.rejects(
    () => servicio.cotizarViaje({ actor: CHOFER, datos: DATOS_VIAJE }),
    (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
  );
});

test('calcularTarifaFinal reparte el total exacto en centavos', async () => {
  const { servicio } = armar({
    parametrosIniciales: {
      viajeBaseCentavos: 1_000,
      viajePorKmCentavos: 0,
      viajePorMinutoCentavos: 0,
    },
    servicioMapas: mapasFijos(0, 0),
  });

  const tarifa = await servicio.calcularTarifaFinal({
    viaje: { recorrido: { distanciaMetros: 0, duracionSegundos: 0 } },
    pasajeros: [
      { clienteUsuarioId: 'pasajero-a' },
      { clienteUsuarioId: 'pasajero-b' },
      'pasajero-c',
    ],
  });

  assert.equal(tarifa.importe, 10);
  assert.equal(tarifa.origen, 'tarifas');
  assert.equal(tarifa.reglaReparto, 'partes_iguales');
  assert.equal(tarifa.versionParametros, 1);
  assert.deepEqual(tarifa.partes, [
    { usuarioId: 'pasajero-a', importeCentavos: 333 },
    { usuarioId: 'pasajero-b', importeCentavos: 333 },
    { usuarioId: 'pasajero-c', importeCentavos: 334 },
  ]);
  assert.equal(
    tarifa.partes.reduce((total, parte) => total + parte.importeCentavos, 0),
    1_000,
  );
});

test('calcularTarifaFinal exige un recorrido registrado', async () => {
  const { servicio } = armar();

  await assert.rejects(
    () => servicio.calcularTarifaFinal({
      viaje: { recorrido: null },
      pasajeros: [PASAJERO],
    }),
    (error) => error.codigo === 'DATO_TARIFA_INVALIDO' && error.estadoHttp === 400,
  );
});

test('RF-7.4: el cargo de cancelación usa la distancia estimada y el tope', async () => {
  const { servicio } = armar();
  const normal = await servicio.calcularCargoCancelacion({
    viaje: { estimacion: { distanciaMetros: 2_100 } },
    motivo: 'El conductor ya había arribado.',
  });

  // 500 + 50 * 2,1 km = 605.
  assert.equal(normal.importe, 605);
  assert.equal(normal.moneda, 'ARS');
  assert.equal(normal.origen, 'tarifas');
  assert.equal(normal.detalle.versionParametros, 1);
  assert.equal(normal.detalle.kilometrosEstimados, 2.1);
  assert.equal(normal.detalle.tope, 3000);
  assert.match(normal.detalle.motivo, /arribado/);

  const { servicio: conTope } = armar({
    parametrosIniciales: {
      cargoCancelacionBaseCentavos: 1_000,
      cargoCancelacionPorKmCentavos: 1_000,
      cargoCancelacionMaximoCentavos: 1_500,
    },
  });
  const topeada = await conTope.calcularCargoCancelacion({
    viaje: { estimacion: { distanciaMetros: 50_000 } },
    motivo: 'Recorrido largo',
  });
  assert.equal(topeada.importe, 15);
  assert.equal(topeada.detalle.tope, 15);
});

test('VC-4: la estimación compartida reparte en partes iguales con origen de M7', async () => {
  const { servicio } = armar();

  const estimacion = await servicio.estimarViajeCompartido({
    ruta: { distanciaMetros: 1_500, duracionSegundos: 300 },
    cantidadPasajeros: 2,
  });

  assert.equal(estimacion.importe, 750);
  assert.equal(estimacion.moneda, 'ARS');
  assert.equal(estimacion.origen, 'tarifas');
  assert.equal(estimacion.reglaReparto, 'partes_iguales');
  assert.equal(estimacion.detalle.versionParametros, 1);
  assert.equal(estimacion.detalle.totalEstimado, 1500);
  assert.equal(estimacion.detalle.importePorPasajero, 750);
  assert.equal(estimacion.detalle.cantidadPasajeros, 2);
});

test('sin parámetros vigentes o sin mapas la tarifa responde 503', async () => {
  const repositorioVacio = {
    async obtenerVigentes() {
      return null;
    },
    async crearParametros() {
      throw new Error('no se usa');
    },
    async guardarCotizacion() {
      throw new Error('no se usa');
    },
    async buscarCotizacion() {
      return null;
    },
  };
  const sinParametros = crearServicioTarifas({
    repositorio: repositorioVacio,
    servicioMapas: mapasFijos(),
    reloj: relojControlable(),
    cotizacionTtlMs: 600_000,
  });

  for (const operacion of [
    () => sinParametros.obtenerParametros(),
    () => sinParametros.calcularCotizacion({ usuarioId: PASAJERO, datos: DATOS_VIAJE }),
    () => sinParametros.calcularCargoCancelacion({ viaje: {}, motivo: 'Sin parámetros' }),
  ]) {
    await assert.rejects(
      operacion,
      (error) => error.codigo === 'TARIFA_NO_DISPONIBLE' && error.estadoHttp === 503,
    );
  }

  const { servicio: sinMapas } = armar({ servicioMapas: null });
  await assert.rejects(
    () => sinMapas.calcularCotizacion({ usuarioId: PASAJERO, datos: DATOS_VIAJE }),
    (error) => error.codigo === 'TARIFA_NO_DISPONIBLE' && error.estadoHttp === 503,
  );
});

test('la cotización valida el recorrido y los datos del vehículo', async () => {
  const { servicio } = armar();

  await assert.rejects(
    () => servicio.calcularCotizacion({
      usuarioId: PASAJERO,
      datos: { ...DATOS_VIAJE, origen: { latitud: 100, longitud: 0 } },
    }),
    (error) => error.codigo === 'DATO_TARIFA_INVALIDO' && error.estadoHttp === 400,
  );

  await assert.rejects(
    () => servicio.calcularCotizacion({
      usuarioId: PASAJERO,
      datos: { ...DATOS_VIAJE, destino: { ...ORIGEN } },
    }),
    (error) => error.codigo === 'DATO_TARIFA_INVALIDO' && error.estadoHttp === 400,
  );

  await assert.rejects(
    () => servicio.calcularCotizacion({
      usuarioId: PASAJERO,
      datos: { ...DATOS_VIAJE, tipoVehiculo: 'camion' },
    }),
    (error) => error.codigo === 'DATO_TARIFA_INVALIDO' && error.estadoHttp === 400,
  );
});
