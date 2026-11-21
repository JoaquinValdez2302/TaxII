import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioMetodosPagoMemoria } from '../../../src/infra/memoria/tarifas/repositorioMetodosPagoMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { crearTokenizadorSimulado } from '../../../src/infra/tarifas/tokenizadorSimulado.js';
import { crearPasarelaPagosSimulada } from '../../../src/infra/tarifas/pasarelaPagosSimulada.js';

const PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const CHOFER = { id: randomUUID(), rol: 'chofer' };
const OPERADOR = { id: randomUUID(), rol: 'operador' };
const ADMINISTRADOR = { id: randomUUID(), rol: 'administrador' };

/** Base de 10,00: una única orden capturada de 1 000 centavos por viaje. */
const PARAMETROS = {
  viajeBaseCentavos: 1_000,
  viajePorKmCentavos: 0,
  viajePorMinutoCentavos: 0,
};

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

function armar({ parametrosIniciales = PARAMETROS } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioTarifasMemoria({ parametrosIniciales });
  const repositorioMetodosPago = crearRepositorioMetodosPagoMemoria();
  const repositorioOrdenes = crearRepositorioOrdenesMemoria();
  const servicio = crearServicioTarifas({
    repositorio,
    repositorioMetodosPago,
    repositorioOrdenes,
    tokenizador: crearTokenizadorSimulado(),
    pasarelaPagos: crearPasarelaPagosSimulada(),
    servicioMapas: null,
    reloj,
    cotizacionTtlMs: 600_000,
  });
  return { servicio, repositorio, repositorioMetodosPago, repositorioOrdenes, reloj };
}

function codigoEsperado(codigo, estadoHttp) {
  return (error) => error.codigo === codigo && error.estadoHttp === estadoHttp;
}

/** Registra un método predeterminado y finaliza un viaje para obtener una orden capturada. */
async function ordenCapturada(contexto, { distanciaMetros = 0 } = {}) {
  const { servicio, reloj } = contexto;
  await servicio.registrarMetodoPago({
    actor: PASAJERO,
    datos: { token: 'tok_visa_4242' },
  });
  reloj.avanzar();
  const viaje = {
    id: randomUUID(),
    clienteUsuarioId: PASAJERO.id,
    conductorUsuarioId: CHOFER.id,
    recorrido: { distanciaMetros, duracionSegundos: 0 },
    estado: 'finalizado',
  };
  const { ordenes: [orden] } = await servicio.registrarTarifaFinal({
    viaje,
    pasajeros: [PASAJERO.id],
  });
  assert.equal(orden.estado, 'capturada');
  return { orden, viaje };
}

test('RF-7.5: un reintegro parcial acumula el importe y deja la orden reintegrada_parcial',
  async () => {
    const contexto = armar();
    const { servicio, repositorioOrdenes, reloj } = contexto;
    const { orden } = await ordenCapturada(contexto);
    reloj.avanzar();

    const reintegro = await servicio.reintegrarOrden({
      actor: OPERADOR,
      ordenId: orden.id,
      importe: 4,
      motivo: 'Ajuste acordado con el pasajero.',
    });

    assert.equal(reintegro.orden.id, orden.id);
    assert.equal(reintegro.orden.estado, 'reintegrada_parcial');
    assert.equal(reintegro.orden.importe, 10);
    assert.equal(reintegro.orden.reintegrado, 4);
    assert.equal(reintegro.orden.comision, orden.comision);

    assert.deepEqual(Object.keys(reintegro.operacion).sort(), CAMPOS_OPERACION);
    assert.equal(reintegro.operacion.tipo, 'reintegro');
    assert.equal(reintegro.operacion.estado, 'reintegrada');
    assert.equal(reintegro.operacion.importe, 4);
    assert.equal(reintegro.operacion.moneda, 'ARS');
    assert.equal(reintegro.operacion.ordenId, orden.id);
    assert.match(reintegro.operacion.referencia, /^sim-ref-[0-9a-f-]{36}$/);
    assert.equal(reintegro.operacion.datos, undefined);
    assert.equal(reintegro.operacion.actorUsuarioId, undefined);

    const guardada = await repositorioOrdenes.buscar(orden.id);
    assert.equal(guardada.reintegradoCentavos, 400);
    assert.equal(guardada.estado, 'reintegrada_parcial');

    const operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
    const registrada = operaciones.find((operacion) => operacion.tipo === 'reintegro');
    assert.equal(registrada.importeCentavos, 400);
    // El motivo y el actor quedan en el historial interno, no en la vista pública.
    assert.deepEqual(registrada.datos, { motivo: 'Ajuste acordado con el pasajero.' });
    assert.equal(registrada.actorUsuarioId, OPERADOR.id);
    assert.equal(registrada.referencia, reintegro.operacion.referencia);
  });

test('RF-7.5: el segundo reintegro completa el total y agota el saldo', async () => {
  const contexto = armar();
  const { servicio, repositorioOrdenes, reloj } = contexto;
  const { orden } = await ordenCapturada(contexto);
  reloj.avanzar();

  await servicio.reintegrarOrden({
    actor: ADMINISTRADOR,
    ordenId: orden.id,
    importe: 4,
    motivo: 'Primera devolución parcial.',
  });
  reloj.avanzar();
  const total = await servicio.reintegrarOrden({
    actor: OPERADOR,
    ordenId: orden.id,
    importe: 6,
    motivo: 'Segunda devolución del saldo.',
  });
  assert.equal(total.orden.estado, 'reintegrada_total');
  assert.equal(total.orden.reintegrado, 10);

  // Ya no queda saldo ni estado reintegrable.
  await assert.rejects(
    () => servicio.reintegrarOrden({
      actor: OPERADOR,
      ordenId: orden.id,
      importe: 1,
      motivo: 'Intento posterior al reintegro total.',
    }),
    codigoEsperado('ORDEN_NO_REINTEGRABLE', 409),
  );

  const operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  assert.deepEqual(
    operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura', 'reintegro', 'reintegro'],
  );
  const guardada = await repositorioOrdenes.buscar(orden.id);
  assert.equal(guardada.reintegradoCentavos, 1_000);
});

test('RF-7.5: un importe mayor al saldo reintegrable responde REINTEGRO_INVALIDO',
  async () => {
    const contexto = armar();
    const { servicio, reloj } = contexto;
    const { orden } = await ordenCapturada(contexto);
    reloj.avanzar();

    await assert.rejects(
      () => servicio.reintegrarOrden({
        actor: OPERADOR,
        ordenId: orden.id,
        importe: 10.01,
        motivo: 'Importe por encima de lo capturado.',
      }),
      codigoEsperado('REINTEGRO_INVALIDO', 409),
    );

    await servicio.reintegrarOrden({
      actor: OPERADOR,
      ordenId: orden.id,
      importe: 7,
      motivo: 'Reintegro parcial previo.',
    });
    reloj.avanzar();

    // El saldo restante es 3,00: pedir 3,01 no puede pasar aunque sea menor al importe total.
    await assert.rejects(
      () => servicio.reintegrarOrden({
        actor: OPERADOR,
        ordenId: orden.id,
        importe: 3.01,
        motivo: 'Intento por encima del saldo restante.',
      }),
      codigoEsperado('REINTEGRO_INVALIDO', 409),
    );

    const guardada = await contexto.repositorioOrdenes.buscar(orden.id);
    assert.equal(guardada.reintegradoCentavos, 700);
    assert.equal(guardada.estado, 'reintegrada_parcial');
  });

test('RF-7.5: sólo operadores y administradores pueden reintegrar', async () => {
  const contexto = armar();
  const { servicio, repositorioOrdenes, reloj } = contexto;
  const { orden } = await ordenCapturada(contexto);
  reloj.avanzar();

  for (const actor of [PASAJERO, CHOFER]) {
    await assert.rejects(
      () => servicio.reintegrarOrden({
        actor,
        ordenId: orden.id,
        importe: 1,
        motivo: 'Intento de reintegro sin rol.',
      }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      actor.rol,
    );
  }

  const guardada = await repositorioOrdenes.buscar(orden.id);
  assert.equal(guardada.reintegradoCentavos, 0);
  assert.equal(guardada.estado, 'capturada');
});

test('RF-7.5: una orden que no está capturada no es reintegrable', async () => {
  const contexto = armar();
  const { servicio, repositorioOrdenes, reloj } = contexto;
  const { orden } = await ordenCapturada(contexto);
  reloj.avanzar();

  // Una orden pendiente (sin captura) no tiene dinero que devolver.
  const pendiente = await repositorioOrdenes.crearSiFalta({
    ...(await repositorioOrdenes.buscar(orden.id)),
    id: randomUUID(),
    viajeId: randomUUID(),
    estado: 'pendiente',
    comisionCentavos: null,
    netoCentavos: null,
    capturadoEn: null,
    reintegradoCentavos: 0,
  });

  for (const ordenId of [pendiente.id, randomUUID()]) {
    const esperado = ordenId === pendiente.id
      ? codigoEsperado('ORDEN_NO_REINTEGRABLE', 409)
      : codigoEsperado('ORDEN_NO_ENCONTRADA', 404);
    await assert.rejects(
      () => servicio.reintegrarOrden({
        actor: OPERADOR,
        ordenId,
        importe: 1,
        motivo: 'Intento sobre una orden no capturada.',
      }),
      esperado,
      ordenId,
    );
  }
});

test('RF-7.5: el importe y el motivo se validan antes de tocar la orden', async () => {
  const contexto = armar();
  const { servicio, reloj } = contexto;
  const { orden } = await ordenCapturada(contexto);
  reloj.avanzar();

  const casos = [
    { importe: 0, motivo: 'Importe nulo.' },
    { importe: -1, motivo: 'Importe negativo.' },
    { importe: 'cuatro', motivo: 'Importe no numérico.' },
    { importe: 1, motivo: 'no' },
    { importe: 1, motivo: 'x'.repeat(301) },
  ];
  for (const datos of casos) {
    await assert.rejects(
      () => servicio.reintegrarOrden({ actor: OPERADOR, ordenId: orden.id, ...datos }),
      codigoEsperado('DATO_TARIFA_INVALIDO', 400),
      JSON.stringify(datos),
    );
  }
  await assert.rejects(
    () => servicio.reintegrarOrden({ actor: OPERADOR, ordenId: '', importe: 1, motivo: 'Sin orden' }),
    codigoEsperado('DATO_TARIFA_INVALIDO', 400),
  );
});

test('RF-7.4 y RF-7.5: un cargo de cancelación capturado también se reintegra', async () => {
  const contexto = armar();
  const { servicio, repositorioOrdenes, reloj } = contexto;
  await servicio.registrarMetodoPago({
    actor: PASAJERO,
    datos: { token: 'tok_visa_4242' },
  });
  reloj.avanzar();

  const cargo = await servicio.registrarCargoCancelacion({
    viaje: {
      id: randomUUID(),
      clienteUsuarioId: PASAJERO.id,
      conductorUsuarioId: CHOFER.id,
      estimacion: { distanciaMetros: 0, duracionSegundos: 600 },
    },
    motivo: 'Cancelación fuera de la ventana de gracia.',
  });
  assert.equal(cargo.estado, 'capturada');
  reloj.avanzar();

  const reintegro = await servicio.reintegrarOrden({
    actor: OPERADOR,
    ordenId: cargo.ordenId,
    importe: 5,
    motivo: 'Se devuelve la mitad del cargo.',
  });
  assert.equal(reintegro.orden.tipo, 'cancelacion');
  assert.equal(reintegro.orden.estado, 'reintegrada_parcial');
  assert.equal(reintegro.orden.reintegrado, 5);

  const guardada = await repositorioOrdenes.buscar(cargo.ordenId);
  assert.equal(guardada.reintegradoCentavos, 500);
});

test('RF-7.5: dos reintegros concurrentes no superan el importe capturado', async () => {
  const contexto = armar();
  const { servicio, repositorioOrdenes, reloj } = contexto;
  const { orden } = await ordenCapturada(contexto);
  reloj.avanzar();

  // Cada uno pide el 60 % del importe: por separado entran, juntos superan lo capturado.
  const resultados = await Promise.allSettled([
    servicio.reintegrarOrden({
      actor: OPERADOR,
      ordenId: orden.id,
      importe: 6,
      motivo: 'Reintegro concurrente uno.',
    }),
    servicio.reintegrarOrden({
      actor: ADMINISTRADOR,
      ordenId: orden.id,
      importe: 6,
      motivo: 'Reintegro concurrente dos.',
    }),
  ]);

  const exitosos = resultados.filter((resultado) => resultado.status === 'fulfilled');
  const rechazados = resultados.filter((resultado) => resultado.status === 'rejected');
  assert.equal(exitosos.length, 1);
  assert.equal(rechazados.length, 1);
  assert.equal(rechazados[0].reason.codigo, 'REINTEGRO_INVALIDO');
  assert.equal(rechazados[0].reason.estadoHttp, 409);

  const guardada = await repositorioOrdenes.buscar(orden.id);
  assert.ok(guardada.reintegradoCentavos <= guardada.importeCentavos);
  assert.equal(guardada.reintegradoCentavos, 600);
  assert.equal(guardada.estado, 'reintegrada_parcial');
  assert.equal(
    (await repositorioOrdenes.listarOperaciones(orden.id))
      .filter((operacion) => operacion.tipo === 'reintegro').length,
    1,
  );
});
