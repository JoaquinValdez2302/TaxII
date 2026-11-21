import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { OrdenCobro } from '../../../src/dominio/tarifas/modelos.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioMetodosPagoMemoria } from '../../../src/infra/memoria/tarifas/repositorioMetodosPagoMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { crearTokenizadorSimulado } from '../../../src/infra/tarifas/tokenizadorSimulado.js';
import { crearPasarelaPagosSimulada } from '../../../src/infra/tarifas/pasarelaPagosSimulada.js';

const PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const OTRO_PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const CHOFER = { id: randomUUID(), rol: 'chofer' };
const OPERADOR = { id: randomUUID(), rol: 'operador' };
const ADMINISTRADOR = { id: randomUUID(), rol: 'administrador' };

/** Base de 10,00 por viaje: el reparto de tres pagadores deja 333/333/334 centavos. */
const PARAMETROS_REPARTO = {
  viajeBaseCentavos: 1_000,
  viajePorKmCentavos: 0,
  viajePorMinutoCentavos: 0,
};

const CAMPOS_ORDEN = [
  'actualizadoEn', 'capturadoEn', 'comision', 'conductorUsuarioId', 'creadoEn', 'estado',
  'id', 'importe', 'metodoPagoId', 'moneda', 'motivoEstado', 'neto', 'reglaReparto',
  'reintegrado', 'reservaId', 'tipo', 'usuarioId', 'viajeId',
];
const CAMPOS_OPERACION = [
  'estado', 'id', 'importe', 'moneda', 'ocurridoEn', 'ordenId', 'referencia', 'tipo',
];

function relojControlable(inicio = new Date('2026-11-21T12:00:00.000Z')) {
  let actual = new Date(inicio);
  return {
    ahora: () => new Date(actual),
    avanzar: (ms = 1_000) => {
      actual = new Date(actual.getTime() + ms);
      return new Date(actual);
    },
  };
}

function armar({ parametrosIniciales, conOrdenes = true, conPasarela = true } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioTarifasMemoria({ parametrosIniciales });
  const repositorioMetodosPago = crearRepositorioMetodosPagoMemoria();
  const repositorioOrdenes = crearRepositorioOrdenesMemoria();
  const servicio = crearServicioTarifas({
    repositorio,
    repositorioMetodosPago,
    ...(conOrdenes ? { repositorioOrdenes } : {}),
    ...(conPasarela ? { pasarelaPagos: crearPasarelaPagosSimulada() } : {}),
    tokenizador: crearTokenizadorSimulado(),
    servicioMapas: null,
    reloj,
    cotizacionTtlMs: 600_000,
  });
  return { servicio, repositorio, repositorioMetodosPago, repositorioOrdenes, reloj };
}

async function crearMetodo(servicio, reloj, {
  actor = PASAJERO,
  token = 'tok_visa_4242',
  alias,
} = {}) {
  const { metodo } = await servicio.registrarMetodoPago({
    actor,
    datos: { token, ...(alias === undefined ? {} : { alias }) },
  });
  reloj.avanzar();
  return metodo;
}

function viajeDe(pagadores, {
  conductorUsuarioId = CHOFER.id,
  id = randomUUID(),
  distanciaMetros = 0,
  duracionSegundos = 0,
} = {}) {
  return {
    id,
    clienteUsuarioId: pagadores[0],
    conductorUsuarioId,
    recorrido: { distanciaMetros, duracionSegundos },
    estado: 'finalizado',
  };
}

function ordenPendienteDePrueba({
  viajeId, usuarioId, conductorUsuarioId = CHOFER.id, importeCentavos = 1_000,
  creadoEn = new Date('2026-11-21T12:00:00.000Z'),
}) {
  return new OrdenCobro({
    id: randomUUID(),
    usuarioId,
    conductorUsuarioId,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo: 'viaje',
    estado: 'pendiente',
    importeCentavos,
    moneda: 'ARS',
    comisionCentavos: null,
    netoCentavos: null,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: {},
    motivoEstado: null,
    creadoEn,
    actualizadoEn: creadoEn,
    capturadoEn: null,
  });
}

function codigoEsperado(codigo, estadoHttp) {
  return (error) => error.codigo === codigo && error.estadoHttp === estadoHttp;
}

test('registrarTarifaFinal reparte el total exacto y crea una orden por pagador', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  await crearMetodo(servicio, reloj);

  const pagadores = [PASAJERO.id, randomUUID(), randomUUID()];
  const viaje = viajeDe(pagadores);
  const resultado = await servicio.registrarTarifaFinal({ viaje, pasajeros: pagadores });

  assert.equal(resultado.total, 10);
  assert.equal(resultado.moneda, 'ARS');
  assert.equal(resultado.versionParametros, 1);
  assert.equal(resultado.ordenes.length, 3);
  assert.deepEqual(
    resultado.ordenes.map((orden) => Math.round(orden.importe * 100)),
    [333, 333, 334],
  );
  assert.equal(
    resultado.ordenes.reduce((total, orden) => total + Math.round(orden.importe * 100), 0),
    1_000,
  );

  for (const orden of resultado.ordenes) {
    assert.deepEqual(Object.keys(orden).sort(), CAMPOS_ORDEN);
    assert.equal(orden.viajeId, viaje.id);
    assert.equal(orden.conductorUsuarioId, CHOFER.id);
    assert.equal(orden.tipo, 'viaje');
    assert.equal(orden.reglaReparto, 'partes_iguales');
    assert.equal(orden.reintegrado, 0);
    assert.equal(orden.token, undefined);
  }

  const capturada = resultado.ordenes.find((orden) => orden.estado === 'capturada');
  assert.ok(capturada);
  assert.equal(capturada.usuarioId, PASAJERO.id);
  assert.equal(capturada.importe, 3.33);
  assert.equal(capturada.comision, 0.67);
  assert.equal(capturada.neto, 2.66);
  assert.ok(capturada.capturadoEn instanceof Date);
  assert.equal(capturada.motivoEstado, null);

  const sinMetodo = resultado.ordenes.filter((orden) => orden.estado === 'pendiente');
  assert.equal(sinMetodo.length, 2);
  assert.ok(sinMetodo.every((orden) => orden.motivoEstado === 'SIN_METODO_PAGO'));

  const guardada = await repositorioOrdenes.buscar(capturada.id);
  assert.equal(guardada.detalle.versionParametros, 1);
  assert.equal(guardada.detalle.reglaReparto, 'partes_iguales');
  assert.equal(guardada.detalle.totalCentavos, 1_000);
  assert.equal(guardada.detalle.cantidadPasajeros, 3);
  assert.equal(guardada.detalle.desglose.total, 10);
});

test('registrarTarifaFinal es idempotente por viaje, pagador y tipo', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  await crearMetodo(servicio, reloj);

  const pagadores = [PASAJERO.id, randomUUID(), randomUUID()];
  const viaje = viajeDe(pagadores);
  const primera = await servicio.registrarTarifaFinal({ viaje, pasajeros: pagadores });
  reloj.avanzar();

  const segunda = await servicio.registrarTarifaFinal({ viaje, pasajeros: pagadores });
  assert.deepEqual(
    segunda.ordenes.map((orden) => orden.id),
    primera.ordenes.map((orden) => orden.id),
  );
  assert.deepEqual(
    segunda.ordenes.map((orden) => orden.estado),
    primera.ordenes.map((orden) => orden.estado),
  );

  const guardadas = await repositorioOrdenes.listarPorViaje({ viajeId: viaje.id });
  assert.equal(guardadas.length, 3);

  const capturada = primera.ordenes.find((orden) => orden.estado === 'capturada');
  const operaciones = (await repositorioOrdenes.listarOperaciones(capturada.id))
    .map((operacion) => operacion.aPublico());
  assert.equal(operaciones.length, 2);
  assert.deepEqual(
    operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura'],
  );
  assert.equal(operaciones.find((o) => o.tipo === 'autorizacion').referencia,
    `sim-aut-${capturada.id}`);
  assert.equal(operaciones.find((o) => o.tipo === 'captura').referencia,
    `sim-cap-${capturada.id}`);
  for (const operacion of operaciones) {
    assert.deepEqual(Object.keys(operacion).sort(), CAMPOS_OPERACION);
    assert.equal(operacion.datos, undefined);
  }
});

test('sin método de pago la orden queda pendiente con SIN_METODO_PAGO', async () => {
  const { servicio, repositorioOrdenes } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  const viaje = viajeDe([PASAJERO.id]);

  const resultado = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });
  const [orden] = resultado.ordenes;
  assert.equal(orden.estado, 'pendiente');
  assert.equal(orden.motivoEstado, 'SIN_METODO_PAGO');
  assert.equal(orden.metodoPagoId, null);
  assert.equal(orden.comision, null);
  assert.equal(orden.neto, null);
  assert.deepEqual(await repositorioOrdenes.listarOperaciones(orden.id), []);
});

test('un rechazo deja la orden pendiente y el reintento con otro método la captura', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  const rechazo = await crearMetodo(servicio, reloj, { token: 'tok_rechazo_0000' });
  const viaje = viajeDe([PASAJERO.id]);

  const primera = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });
  const [orden] = primera.ordenes;
  assert.equal(orden.estado, 'pendiente');
  assert.equal(orden.motivoEstado, 'PAGO_RECHAZADO');
  assert.equal(orden.metodoPagoId, rechazo.id);

  let operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  assert.equal(operaciones.length, 1);
  assert.equal(operaciones[0].tipo, 'rechazo');
  assert.equal(operaciones[0].estado, 'rechazada');
  assert.equal(operaciones[0].referencia, `sim-rechazo-${orden.id}`);

  // Un segundo intento con el mismo método no duplica la operación de rechazo (RF-7.6).
  await assert.rejects(
    () => servicio.pagarOrden({ actor: PASAJERO, ordenId: orden.id }),
    codigoEsperado('PAGO_RECHAZADO', 402),
  );
  operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  assert.equal(operaciones.filter((o) => o.tipo === 'rechazo').length, 1);

  // El pagador corrige el método y reintenta la misma orden pendiente.
  reloj.avanzar();
  const visa = await crearMetodo(servicio, reloj);
  await servicio.actualizarMetodoPago({
    actor: PASAJERO,
    metodoId: visa.id,
    datos: { predeterminado: true },
  });

  const pagada = await servicio.pagarOrden({ actor: PASAJERO, ordenId: orden.id });
  assert.equal(pagada.orden.estado, 'capturada');
  assert.equal(pagada.orden.motivoEstado, null);
  assert.equal(pagada.orden.metodoPagoId, visa.id);
  assert.equal(pagada.orden.comision, 2);
  assert.equal(pagada.orden.neto, 8);
  assert.ok(pagada.orden.capturadoEn instanceof Date);

  operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  assert.equal(operaciones.length, 3);
  assert.deepEqual(
    operaciones.map((o) => o.tipo).sort(),
    ['autorizacion', 'captura', 'rechazo'],
  );
});

test('pagarOrden sólo acepta al pagador y una orden pendiente', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  await crearMetodo(servicio, reloj);
  const viaje = viajeDe([PASAJERO.id]);
  const { ordenes: [capturada] } = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });

  // Repetir el pago de una orden capturada devuelve la misma fila sin volver a cobrar.
  const repetida = await servicio.pagarOrden({ actor: PASAJERO, ordenId: capturada.id });
  assert.deepEqual(repetida.orden, capturada);
  const operaciones = await repositorioOrdenes.listarOperaciones(capturada.id);
  assert.equal(operaciones.length, 2);

  await assert.rejects(
    () => servicio.pagarOrden({
      actor: { id: randomUUID(), rol: 'pasajero' },
      ordenId: capturada.id,
    }),
    codigoEsperado('ORDEN_AJENA', 403),
  );
  await assert.rejects(
    () => servicio.pagarOrden({ actor: CHOFER, ordenId: capturada.id }),
    codigoEsperado('ORDEN_AJENA', 403),
  );
  await assert.rejects(
    () => servicio.pagarOrden({ actor: PASAJERO, ordenId: randomUUID() }),
    codigoEsperado('ORDEN_NO_ENCONTRADA', 404),
  );

  const autorizada = await repositorioOrdenes.crearSiFalta(new OrdenCobro({
    ...ordenPendienteDePrueba({
      viajeId: randomUUID(), usuarioId: PASAJERO.id,
    }),
    estado: 'autorizada',
  }));
  await assert.rejects(
    () => servicio.pagarOrden({ actor: PASAJERO, ordenId: autorizada.id }),
    codigoEsperado('ORDEN_NO_PAGABLE', 409),
  );
});

test('pagarOrden valida la pertenencia y el estado activo del método', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  const viaje = viajeDe([PASAJERO.id]);
  const orden = await repositorioOrdenes.crearSiFalta(
    ordenPendienteDePrueba({ viajeId: viaje.id, usuarioId: PASAJERO.id }),
  );

  const ajeno = await crearMetodo(servicio, reloj, { actor: OTRO_PASAJERO });
  await assert.rejects(
    () => servicio.pagarOrden({
      actor: PASAJERO, ordenId: orden.id, metodoPagoId: ajeno.id,
    }),
    codigoEsperado('METODO_PAGO_AJENO', 403),
  );

  // Sin método propio ni predeterminado, el pago no inventa uno.
  await assert.rejects(
    () => servicio.pagarOrden({ actor: PASAJERO, ordenId: orden.id }),
    codigoEsperado('SIN_METODO_PAGO', 409),
  );

  const propio = await crearMetodo(servicio, reloj);
  await servicio.eliminarMetodoPago({ actor: PASAJERO, metodoId: propio.id });
  await assert.rejects(
    () => servicio.pagarOrden({
      actor: PASAJERO, ordenId: orden.id, metodoPagoId: propio.id,
    }),
    codigoEsperado('METODO_PAGO_NO_ENCONTRADO', 404),
  );

  const siguenPendientes = await repositorioOrdenes.buscar(orden.id);
  assert.equal(siguenPendientes.estado, 'pendiente');
  assert.equal(siguenPendientes.motivoEstado, null);
});

test('obtenerOrden autoriza al pagador, al conductor y al personal', async () => {
  const { servicio, reloj } = armar({ parametrosIniciales: PARAMETROS_REPARTO });
  await crearMetodo(servicio, reloj);
  const viaje = viajeDe([PASAJERO.id]);
  const { ordenes: [orden] } = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });

  for (const actor of [PASAJERO, CHOFER, OPERADOR, ADMINISTRADOR]) {
    const vista = await servicio.obtenerOrden({ actor, ordenId: orden.id });
    assert.deepEqual(vista.orden, orden, actor.rol);
    // El detalle agrega las operaciones del historial, ya en su vista pública.
    assert.equal(vista.operaciones.length, 2, actor.rol);
    assert.deepEqual(
      vista.operaciones.map((operacion) => operacion.tipo).sort(),
      ['autorizacion', 'captura'],
    );
    for (const operacion of vista.operaciones) {
      assert.deepEqual(Object.keys(operacion).sort(), CAMPOS_OPERACION);
      assert.equal(operacion.ordenId, orden.id);
      assert.equal(operacion.datos, undefined);
      assert.equal(operacion.actorUsuarioId, undefined);
    }
  }

  await assert.rejects(
    () => servicio.obtenerOrden({
      actor: { id: randomUUID(), rol: 'pasajero' },
      ordenId: orden.id,
    }),
    codigoEsperado('ORDEN_AJENA', 403),
  );
  await assert.rejects(
    () => servicio.obtenerOrden({ actor: PASAJERO, ordenId: randomUUID() }),
    codigoEsperado('ORDEN_NO_ENCONTRADA', 404),
  );
});

test('listarPagosDeUsuario pagina sólo las órdenes propias', async () => {
  const { servicio, reloj } = armar({ parametrosIniciales: PARAMETROS_REPARTO });
  const propios = [];
  for (let indice = 0; indice < 3; indice += 1) {
    const viaje = viajeDe([PASAJERO.id]);
    const { ordenes: [orden] } = await servicio.registrarTarifaFinal({
      viaje,
      pasajeros: [PASAJERO.id],
    });
    propios.push({ viajeId: viaje.id, ordenId: orden.id });
    reloj.avanzar();
  }
  const ajeno = viajeDe([OTRO_PASAJERO.id]);
  await servicio.registrarTarifaFinal({ viaje: ajeno, pasajeros: [OTRO_PASAJERO.id] });

  const primera = await servicio.listarPagosDeUsuario({
    actor: PASAJERO, limite: 2,
  });
  assert.equal(primera.total, 3);
  assert.equal(primera.ordenes.length, 2);
  assert.equal(primera.siguienteCursor, '2');
  assert.ok(primera.ordenes.every((orden) => orden.usuarioId === PASAJERO.id));
  assert.deepEqual(
    primera.ordenes.map((orden) => orden.viajeId),
    [propios[2].viajeId, propios[1].viajeId],
  );
  assert.equal(primera.ordenes.some((orden) => orden.viajeId === ajeno.id), false);

  const segunda = await servicio.listarPagosDeUsuario({
    actor: PASAJERO, limite: 2, cursor: '2',
  });
  assert.equal(segunda.total, 3);
  assert.equal(segunda.ordenes.length, 1);
  assert.equal(segunda.ordenes[0].viajeId, propios[0].viajeId);
  assert.equal(segunda.siguienteCursor, null);

  await assert.rejects(
    () => servicio.listarPagosDeUsuario({ actor: CHOFER }),
    codigoEsperado('ROL_INSUFICIENTE', 403),
  );
});

test('listarOrdenesDeViaje autoriza y el personal puede recibir una lista vacía', async () => {
  const { servicio, reloj } = armar({ parametrosIniciales: PARAMETROS_REPARTO });
  const viaje = viajeDe([PASAJERO.id]);
  const vacio = await servicio.listarOrdenesDeViaje({
    actor: OPERADOR, viajeId: viaje.id,
  });
  assert.deepEqual(vacio, { viajeId: viaje.id, ordenes: [] });
  // Sin órdenes no hay resumen que publicar: el personal recibe el listado vacío y nada más.
  assert.equal(vacio.tarifa, undefined);
  await assert.rejects(
    () => servicio.listarOrdenesDeViaje({ actor: PASAJERO, viajeId: viaje.id }),
    codigoEsperado('ORDEN_NO_ENCONTRADA', 404),
  );

  await crearMetodo(servicio, reloj);
  const { ordenes } = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });
  for (const actor of [PASAJERO, CHOFER, OPERADOR, ADMINISTRADOR]) {
    const listado = await servicio.listarOrdenesDeViaje({ actor, viajeId: viaje.id });
    assert.equal(listado.viajeId, viaje.id);
    assert.deepEqual(listado.ordenes, ordenes, actor.rol);
    // El resumen se deriva de las órdenes: no repite desglose ni el id de la versión.
    assert.deepEqual(listado.tarifa, {
      importe: 10,
      moneda: 'ARS',
      reglaReparto: 'partes_iguales',
      versionParametros: 1,
      cantidadPasajeros: 1,
    }, actor.rol);
    assert.equal(listado.tarifa.parametrosId, undefined);
    assert.equal(listado.tarifa.desglose, undefined);
  }
  await assert.rejects(
    () => servicio.listarOrdenesDeViaje({
      actor: { id: randomUUID(), rol: 'pasajero' },
      viajeId: viaje.id,
    }),
    codigoEsperado('ORDEN_AJENA', 403),
  );
});

test('listarOrdenesDeViaje suma las partes de un viaje compartido', async () => {
  const { servicio, reloj } = armar({ parametrosIniciales: PARAMETROS_REPARTO });
  await crearMetodo(servicio, reloj, { actor: PASAJERO });
  await crearMetodo(servicio, reloj, { actor: OTRO_PASAJERO });
  const viaje = viajeDe([PASAJERO.id, OTRO_PASAJERO.id]);
  await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id, OTRO_PASAJERO.id],
  });

  const listado = await servicio.listarOrdenesDeViaje({
    actor: CHOFER,
    viajeId: viaje.id,
  });
  assert.equal(listado.ordenes.length, 2);
  assert.equal(listado.tarifa.cantidadPasajeros, 2);
  // La suma de las partes es exactamente el total del viaje, sin perder centavos.
  assert.equal(listado.tarifa.importe, 10);
  assert.equal(
    listado.ordenes.reduce((total, orden) => total + Math.round(orden.importe * 100), 0),
    1_000,
  );
});

test('la orden y la operación públicas no exponen tokens ni datos internos', async () => {
  const { servicio, repositorioOrdenes, reloj } = armar({
    parametrosIniciales: PARAMETROS_REPARTO,
  });
  const metodo = await crearMetodo(servicio, reloj);
  const viaje = viajeDe([PASAJERO.id]);
  const { ordenes: [orden] } = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });

  assert.deepEqual(Object.keys(orden).sort(), CAMPOS_ORDEN);
  assert.equal(orden.detalle, undefined);
  assert.equal(orden.token, undefined);
  assert.equal(orden.pan, undefined);
  assert.equal(orden.metodoPagoId, metodo.id);
  assert.equal(JSON.stringify(orden).includes('sim-visa-4242'), false);

  const [operacion] = (await repositorioOrdenes.listarOperaciones(orden.id))
    .map((evento) => evento.aPublico());
  assert.deepEqual(Object.keys(operacion).sort(), CAMPOS_OPERACION);
  assert.equal(operacion.datos, undefined);
  assert.equal(operacion.actorUsuarioId, undefined);
});

test('sin repositorio de órdenes o sin pasarela la operación responde 503', async () => {
  const viaje = viajeDe([PASAJERO.id]);

  const { servicio: sinOrdenes } = armar({ conOrdenes: false });
  await assert.rejects(
    () => sinOrdenes.registrarTarifaFinal({ viaje, pasajeros: [PASAJERO.id] }),
    codigoEsperado('TARIFA_NO_DISPONIBLE', 503),
  );

  const { servicio: sinPasarela } = armar({ conPasarela: false });
  await assert.rejects(
    () => sinPasarela.registrarTarifaFinal({ viaje, pasajeros: [PASAJERO.id] }),
    codigoEsperado('TARIFA_NO_DISPONIBLE', 503),
  );
});
