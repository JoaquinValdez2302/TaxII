import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { OrdenCobro } from '../../../src/dominio/tarifas/modelos.js';
import {
  netoLiquidadoCentavos, periodoLiquidacion,
} from '../../../src/dominio/tarifas/valores.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { crearRepositorioLiquidacionesMemoria } from '../../../src/infra/memoria/tarifas/repositorioLiquidacionesMemoria.js';

const PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const CHOFER = { id: randomUUID(), rol: 'chofer' };
const OTRO_CHOFER = { id: randomUUID(), rol: 'chofer' };
const OPERADOR = { id: randomUUID(), rol: 'operador' };
const ADMINISTRADOR = { id: randomUUID(), rol: 'administrador' };

const CAMPOS_LIQUIDACION = [
  'actualizadoEn', 'cantidadOrdenes', 'comision', 'conductorUsuarioId', 'creadoEn', 'creadoPor',
  'desde', 'estado', 'hasta', 'id', 'liquidadaEn', 'liquidadaPor', 'moneda', 'referencia',
  'totalBruto', 'totalNeto',
];
const CAMPOS_LINEA = [
  'capturadoEn', 'comision', 'id', 'importe', 'liquidacionId', 'moneda', 'neto', 'ordenId',
  'viajeId',
];

function relojControlable(inicio = new Date('2026-11-20T12:00:00.000Z')) {
  let actual = new Date(inicio);
  return {
    ahora: () => new Date(actual),
    avanzar: (ms = 1_000) => {
      actual = new Date(actual.getTime() + ms);
      return new Date(actual);
    },
    fijar: (valor) => {
      actual = new Date(valor);
      return new Date(actual);
    },
  };
}

function armar() {
  const reloj = relojControlable();
  // El `Set` compartido emula el `UNIQUE (orden_id)` de `tarifas.liquidacion_ordenes`.
  const ordenesEnLiquidacion = new Set();
  const repositorioOrdenes = crearRepositorioOrdenesMemoria({ ordenesEnLiquidacion });
  const repositorioLiquidaciones = crearRepositorioLiquidacionesMemoria({
    repositorioOrdenes,
    ordenesEnLiquidacion,
  });
  const servicio = crearServicioTarifas({
    repositorio: crearRepositorioTarifasMemoria(),
    repositorioOrdenes,
    repositorioLiquidaciones,
    reloj,
    cotizacionTtlMs: 600_000,
  });
  return { servicio, repositorioOrdenes, repositorioLiquidaciones, reloj };
}

function codigoEsperado(codigo, estadoHttp) {
  return (error) => error.codigo === codigo && error.estadoHttp === estadoHttp;
}

function aCentavos(valor) {
  return Math.round(valor * 100);
}

/**
 * Orden de prueba con datos controlados. Por omisión es una orden de viaje capturada con 20 %
 * de comisión; un estado reintegrado exige `reintegradoCentavos` mayor que cero.
 */
function ordenDePrueba({
  conductorUsuarioId = CHOFER.id,
  usuarioId = PASAJERO.id,
  viajeId = randomUUID(),
  tipo = 'viaje',
  estado = 'capturada',
  importeCentavos = 1_000,
  comisionPct = 20,
  reintegradoCentavos = 0,
  moneda = 'ARS',
  capturadoEn = '2026-11-20T10:00:00.000Z',
  creadoEn = capturadoEn,
} = {}) {
  const capturada = ['capturada', 'reintegrada_parcial', 'reintegrada_total'].includes(estado);
  const comisionCentavos = capturada ? Math.round((importeCentavos * comisionPct) / 100) : null;
  const instante = new Date(creadoEn);

  return new OrdenCobro({
    id: randomUUID(),
    usuarioId,
    conductorUsuarioId,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo,
    estado,
    importeCentavos,
    moneda,
    comisionCentavos,
    netoCentavos: capturada ? importeCentavos - comisionCentavos : null,
    reintegradoCentavos,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1 },
    motivoEstado: estado === 'pendiente' ? 'SIN_METODO_PAGO' : null,
    creadoEn: instante,
    actualizadoEn: instante,
    capturadoEn: capturada ? new Date(capturadoEn) : null,
  });
}

async function crearOrden(contexto, datos = {}) {
  const orden = ordenDePrueba(datos);
  const guardada = await contexto.repositorioOrdenes.crearSiFalta(orden);
  assert.equal(guardada.id, orden.id, 'la orden de prueba debe insertarse, no deduplicarse');
  orden.id = guardada.id;
  return orden;
}

async function crearLiquidacion(contexto, {
  actor = OPERADOR,
  conductorUsuarioId = CHOFER.id,
  desde = '2026-11-20',
  hasta = '2026-11-20',
} = {}) {
  return contexto.servicio.crearLiquidacion({
    actor,
    conductorUsuarioId,
    desde,
    hasta,
  });
}

test('RF-7.8: cada línea descuenta el reintegro y los totales suman exactamente el bruto',
  async () => {
    const contexto = armar();
    const { reloj } = contexto;

    const sinReintegro = await crearOrden(contexto, { importeCentavos: 1_000 });
    const parcial = await crearOrden(contexto, {
      importeCentavos: 999,
      estado: 'reintegrada_parcial',
      reintegradoCentavos: 400,
    });
    // 1 centavo devuelto sobre 1 000 con neto 800 redondea la reducción a 1 centavo.
    const redondeo = await crearOrden(contexto, {
      importeCentavos: 1_000,
      estado: 'reintegrada_parcial',
      reintegradoCentavos: 1,
    });
    reloj.avanzar();

    // La regla pura, además del caso integrado siguiente.
    assert.equal(
      netoLiquidadoCentavos({
        importeCentavos: 1_000, netoCentavos: 800, reintegradoCentavos: 1,
      }),
      799,
    );
    assert.equal(
      netoLiquidadoCentavos({
        importeCentavos: 0, netoCentavos: 0, reintegradoCentavos: 0,
      }),
      0,
    );
    // Un acumulado inconsistente se acota: nunca hay neto negativo ni mayor al original.
    assert.equal(
      netoLiquidadoCentavos({
        importeCentavos: 1_000, netoCentavos: 800, reintegradoCentavos: 1_500,
      }),
      0,
    );

    const resultado = await crearLiquidacion(contexto);
    assert.equal(resultado.creada, true);
    const { liquidacion, lineas } = resultado;
    assert.equal(lineas.length, 3);
    assert.equal(liquidacion.cantidadOrdenes, 3);
    assert.equal(liquidacion.estado, 'pendiente');

    const porOrden = new Map(lineas.map((linea) => [linea.ordenId, linea]));
    const lineaSin = porOrden.get(sinReintegro.id);
    assert.equal(aCentavos(lineaSin.importe), 1_000);
    assert.equal(aCentavos(lineaSin.neto), 800);
    assert.equal(aCentavos(lineaSin.comision), 200);

    // 999 con neto 799 (comisión 200) y 400 devueltos: bruto 599, neto 479 y comisión 120.
    const lineaParcial = porOrden.get(parcial.id);
    assert.equal(aCentavos(lineaParcial.importe), 599);
    assert.equal(aCentavos(lineaParcial.neto), 479);
    assert.equal(aCentavos(lineaParcial.comision), 120);

    // 1 000 con neto 800 y 1 devuelto: reducción de 1 centavo, bruto 999 y comisión 200.
    const lineaRedondeo = porOrden.get(redondeo.id);
    assert.equal(aCentavos(lineaRedondeo.importe), 999);
    assert.equal(aCentavos(lineaRedondeo.neto), 799);
    assert.equal(aCentavos(lineaRedondeo.comision), 200);

    assert.equal(aCentavos(liquidacion.totalBruto), 2_598);
    assert.equal(aCentavos(liquidacion.comision), 520);
    assert.equal(aCentavos(liquidacion.totalNeto), 2_078);
    assert.equal(
      aCentavos(liquidacion.comision) + aCentavos(liquidacion.totalNeto),
      aCentavos(liquidacion.totalBruto),
    );
    for (const linea of lineas) {
      assert.equal(
        aCentavos(linea.comision) + aCentavos(linea.neto),
        aCentavos(linea.importe),
        `la línea ${linea.ordenId} debe repartir su bruto sin perder centavos`,
      );
    }

    // Las líneas se guardan con la liquidación y no salen de otras órdenes.
    const guardadas = await contexto.repositorioLiquidaciones.listarLineas(liquidacion.id);
    assert.equal(guardadas.length, 3);
    assert.deepEqual(Object.keys(guardadas[0].aPublico()).sort(), CAMPOS_LINEA);
  });

test('RF-7.8: la ventana de captura es inclusiva en UTC y excluye los extremos de los días',
  async () => {
    const contexto = armar();
    const inicio = await crearOrden(contexto, { capturadoEn: '2026-11-20T00:00:00.000Z' });
    const fin = await crearOrden(contexto, { capturadoEn: '2026-11-20T23:59:59.999Z' });
    const antes = await crearOrden(contexto, { capturadoEn: '2026-11-19T23:59:59.999Z' });
    const despues = await crearOrden(contexto, { capturadoEn: '2026-11-21T00:00:00.000Z' });

    const delDia20 = await crearLiquidacion(contexto, {
      desde: '2026-11-20', hasta: '2026-11-20',
    });
    assert.equal(delDia20.liquidacion.cantidadOrdenes, 2);
    assert.deepEqual(
      delDia20.lineas.map((linea) => linea.ordenId),
      [inicio.id, fin.id],
    );

    // Períodos contiguos no se solapan y toman cada uno su día.
    const delDia19 = await crearLiquidacion(contexto, {
      desde: '2026-11-19', hasta: '2026-11-19',
    });
    assert.deepEqual(delDia19.lineas.map((linea) => linea.ordenId), [antes.id]);

    const delDia21 = await crearLiquidacion(contexto, {
      desde: '2026-11-21', hasta: '2026-11-21',
    });
    assert.deepEqual(delDia21.lineas.map((linea) => linea.ordenId), [despues.id]);
  });

test('RF-7.8: sólo liquida órdenes de viaje capturadas o parcialmente reintegradas del conductor',
  async () => {
    const contexto = armar();
    const valida = await crearOrden(contexto, { importeCentavos: 2_000 });

    await crearOrden(contexto, { estado: 'pendiente' });
    await crearOrden(contexto, { estado: 'autorizada' });
    await crearOrden(contexto, {
      estado: 'reintegrada_total', importeCentavos: 1_000, reintegradoCentavos: 1_000,
    });
    // Una cancelación no tiene conductor y nunca se liquida.
    await crearOrden(contexto, {
      tipo: 'cancelacion', conductorUsuarioId: null, estado: 'capturada',
    });
    // Orden capturada de otro conductor.
    await crearOrden(contexto, { conductorUsuarioId: OTRO_CHOFER.id });

    const resultado = await crearLiquidacion(contexto);
    assert.equal(resultado.liquidacion.cantidadOrdenes, 1);
    assert.deepEqual(resultado.lineas.map((linea) => linea.ordenId), [valida.id]);

    // Con una orden nueva en el período, otra clave que se superpone se rechaza en el
    // adaptador (la garantía real del solapamiento) antes de incluirla en una segunda
    // liquidación.
    await crearOrden(contexto, { capturadoEn: '2026-11-20T11:00:00.000Z' });
    await assert.rejects(
      () => crearLiquidacion(contexto, { desde: '2026-11-20', hasta: '2026-11-21' }),
      codigoEsperado('PERIODO_SOLAPADO', 409),
    );
  });

test('RF-7.8: sin órdenes liquidables responde SIN_ORDENES_LIQUIDABLES', async () => {
  const contexto = armar();

  await assert.rejects(
    () => crearLiquidacion(contexto),
    codigoEsperado('SIN_ORDENES_LIQUIDABLES', 409),
  );

  // Una orden reintegrada por completo o una cancelación no dejan bruto que liquidar.
  await crearOrden(contexto, {
    estado: 'reintegrada_total', importeCentavos: 1_000, reintegradoCentavos: 1_000,
  });
  await crearOrden(contexto, {
    tipo: 'cancelacion', conductorUsuarioId: null, estado: 'capturada',
  });
  await assert.rejects(
    () => crearLiquidacion(contexto),
    codigoEsperado('SIN_ORDENES_LIQUIDABLES', 409),
  );
  assert.equal(
    (await contexto.repositorioLiquidaciones.listarPorConductor({
      conductorUsuarioId: CHOFER.id, limite: 10, desplazamiento: 0,
    })).total,
    0,
  );
});

test('RF-7.8: monedas distintas en el período responden MONEDA_INCONSISTENTE', async () => {
  const contexto = armar();
  await crearOrden(contexto, { moneda: 'ARS' });
  await crearOrden(contexto, { moneda: 'USD' });

  await assert.rejects(
    () => crearLiquidacion(contexto),
    codigoEsperado('MONEDA_INCONSISTENTE', 409),
  );
  assert.equal(
    (await contexto.repositorioLiquidaciones.listarPorConductor({
      conductorUsuarioId: CHOFER.id, limite: 10, desplazamiento: 0,
    })).total,
    0,
  );
});

test('RF-7.8: la clave (conductor, desde, hasta) es idempotente y no recalcula', async () => {
  const contexto = armar();
  const primeraOrden = await crearOrden(contexto, { importeCentavos: 1_000 });
  contexto.reloj.avanzar();

  const primera = await crearLiquidacion(contexto);
  assert.equal(primera.creada, true);
  assert.equal(primera.liquidacion.cantidadOrdenes, 1);

  // Aparece una orden nueva dentro del mismo período: la clave repetida no la incorpora.
  contexto.reloj.avanzar();
  await crearOrden(contexto, { importeCentavos: 5_000 });
  const repetida = await crearLiquidacion(contexto);

  assert.equal(repetida.creada, false);
  assert.equal(repetida.liquidacion.id, primera.liquidacion.id);
  assert.deepEqual(repetida.liquidacion, primera.liquidacion);
  assert.equal(repetida.lineas.length, 1);
  assert.equal(repetida.lineas[0].ordenId, primeraOrden.id);
  assert.equal(
    (await contexto.repositorioLiquidaciones.listarLineas(primera.liquidacion.id)).length,
    1,
  );
});

test('RF-7.8: un período solapado del mismo conductor responde PERIODO_SOLAPADO', async () => {
  const contexto = armar();
  await crearOrden(contexto);

  const primera = await crearLiquidacion(contexto, {
    desde: '2026-11-20', hasta: '2026-11-21',
  });
  assert.equal(primera.creada, true);

  for (const [desde, hasta] of [
    ['2026-11-21', '2026-11-22'],
    ['2026-11-19', '2026-11-20'],
    ['2026-11-20', '2026-11-20'],
  ]) {
    // La comprobación de solapamiento vive en el adaptador, después de calcular las líneas:
    // hace falta una orden liquidable en el período para llegar hasta ella. Sin candidatas, el
    // servicio responde antes SIN_ORDENES_LIQUIDABLES y el caso no ejercitaría el solapamiento.
    await crearOrden(contexto, { capturadoEn: `${desde}T10:00:00.000Z` });
    await assert.rejects(
      () => crearLiquidacion(contexto, { desde, hasta }),
      codigoEsperado('PERIODO_SOLAPADO', 409),
      `${desde}..${hasta}`,
    );
  }

  // Otro conductor puede liquidar el mismo período: la clave incluye al conductor.
  const otro = await crearOrden(contexto, { conductorUsuarioId: OTRO_CHOFER.id });
  const ajena = await crearLiquidacion(contexto, {
    conductorUsuarioId: OTRO_CHOFER.id,
    desde: '2026-11-20',
    hasta: '2026-11-21',
  });
  assert.equal(ajena.creada, true);
  assert.deepEqual(ajena.lineas.map((linea) => linea.ordenId), [otro.id]);

  // Un período contiguo y no solapado sí se acepta.
  await crearOrden(contexto, { capturadoEn: '2026-11-22T10:00:00.000Z' });
  const contigua = await crearLiquidacion(contexto, {
    desde: '2026-11-22', hasta: '2026-11-22',
  });
  assert.equal(contigua.creada, true);
});

test('RF-7.8: crear y pagar una liquidación exige operador o administrador', async () => {
  const contexto = armar();
  await crearOrden(contexto);

  for (const actor of [PASAJERO, CHOFER]) {
    await assert.rejects(
      () => contexto.servicio.crearLiquidacion({
        actor,
        conductorUsuarioId: CHOFER.id,
        desde: '2026-11-20',
        hasta: '2026-11-20',
      }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      actor.rol,
    );
  }

  const creada = await crearLiquidacion(contexto, { actor: ADMINISTRADOR });
  assert.equal(creada.creada, true);

  for (const actor of [PASAJERO, CHOFER]) {
    await assert.rejects(
      () => contexto.servicio.liquidarLiquidacion({
        actor,
        liquidacionId: creada.liquidacion.id,
      }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      actor.rol,
    );
  }
});

test('RF-7.8: obtenerLiquidacion autoriza al conductor dueño y al personal', async () => {
  const contexto = armar();
  const orden = await crearOrden(contexto);
  const { liquidacion } = await crearLiquidacion(contexto);

  for (const actor of [CHOFER, OPERADOR, ADMINISTRADOR]) {
    const vista = await contexto.servicio.obtenerLiquidacion({
      actor,
      liquidacionId: liquidacion.id,
    });
    assert.deepEqual(vista.liquidacion, liquidacion, actor.rol);
    assert.equal(vista.ordenes.length, 1, actor.rol);
    assert.deepEqual(Object.keys(vista.ordenes[0]).sort(), CAMPOS_LINEA);
    assert.equal(vista.ordenes[0].ordenId, orden.id);
  }

  await assert.rejects(
    () => contexto.servicio.obtenerLiquidacion({
      actor: OTRO_CHOFER,
      liquidacionId: liquidacion.id,
    }),
    codigoEsperado('LIQUIDACION_AJENA', 403),
  );
  await assert.rejects(
    () => contexto.servicio.obtenerLiquidacion({
      actor: CHOFER,
      liquidacionId: randomUUID(),
    }),
    codigoEsperado('LIQUIDACION_NO_ENCONTRADA', 404),
  );
});

test('RF-7.8: el conductor pagina sus liquidaciones y el personal las filtra', async () => {
  const contexto = armar();
  const { servicio, reloj } = contexto;

  const periodos = [
    ['2026-11-18', '2026-11-18'],
    ['2026-11-19', '2026-11-19'],
    ['2026-11-20', '2026-11-20'],
  ];
  const creadas = [];
  for (const [desde, hasta] of periodos) {
    reloj.fijar(`${desde}T12:00:00.000Z`);
    await crearOrden(contexto, { capturadoEn: `${desde}T10:00:00.000Z` });
    creadas.push(await crearLiquidacion(contexto, { desde, hasta }));
  }

  // Una liquidación de otro conductor no aparece en el listado propio.
  reloj.fijar('2026-11-20T18:00:00.000Z');
  await crearOrden(contexto, {
    conductorUsuarioId: OTRO_CHOFER.id,
    capturadoEn: '2026-11-20T10:00:00.000Z',
  });
  await crearLiquidacion(contexto, {
    conductorUsuarioId: OTRO_CHOFER.id,
    desde: '2026-11-20',
    hasta: '2026-11-20',
  });

  const primera = await servicio.listarLiquidacionesDeConductor({
    actor: CHOFER, limite: 2,
  });
  assert.equal(primera.total, 3);
  assert.equal(primera.liquidaciones.length, 2);
  assert.equal(primera.siguienteCursor, '2');
  assert.deepEqual(
    primera.liquidaciones.map((liquidacion) => liquidacion.id),
    [creadas[2].liquidacion.id, creadas[1].liquidacion.id],
  );

  const segunda = await servicio.listarLiquidacionesDeConductor({
    actor: CHOFER, limite: 2, cursor: '2',
  });
  assert.equal(segunda.total, 3);
  assert.deepEqual(segunda.liquidaciones.map((liquidacion) => liquidacion.id), [
    creadas[0].liquidacion.id,
  ]);
  assert.equal(segunda.siguienteCursor, null);

  for (const actor of [PASAJERO, OPERADOR, ADMINISTRADOR]) {
    await assert.rejects(
      () => servicio.listarLiquidacionesDeConductor({ actor }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      actor.rol,
    );
  }

  // Administración: todas, por conductor, por estado y por ventana de alta.
  const todas = await servicio.listarLiquidacionesAdministracion({ actor: OPERADOR });
  assert.equal(todas.total, 4);

  const delChofer = await servicio.listarLiquidacionesAdministracion({
    actor: ADMINISTRADOR, conductorUsuarioId: CHOFER.id,
  });
  assert.equal(delChofer.total, 3);
  assert.ok(delChofer.liquidaciones.every(
    (liquidacion) => liquidacion.conductorUsuarioId === CHOFER.id,
  ));

  const soloDia19 = await servicio.listarLiquidacionesAdministracion({
    actor: OPERADOR, desde: '2026-11-19', hasta: '2026-11-19',
  });
  assert.equal(soloDia19.total, 1);
  assert.equal(soloDia19.liquidaciones[0].id, creadas[1].liquidacion.id);

  await servicio.liquidarLiquidacion({
    actor: OPERADOR,
    liquidacionId: creadas[0].liquidacion.id,
  });
  const liquidadas = await servicio.listarLiquidacionesAdministracion({
    actor: OPERADOR, estado: 'liquidada',
  });
  assert.equal(liquidadas.total, 1);
  assert.equal(liquidadas.liquidaciones[0].id, creadas[0].liquidacion.id);

  const pagina = await servicio.listarLiquidacionesAdministracion({
    actor: OPERADOR, limite: 3,
  });
  assert.equal(pagina.total, 4);
  assert.equal(pagina.liquidaciones.length, 3);
  assert.equal(pagina.siguienteCursor, '3');
  const resto = await servicio.listarLiquidacionesAdministracion({
    actor: OPERADOR, limite: 3, cursor: '3',
  });
  assert.equal(resto.liquidaciones.length, 1);
  assert.equal(resto.siguienteCursor, null);

  for (const actor of [PASAJERO, CHOFER]) {
    await assert.rejects(
      () => servicio.listarLiquidacionesAdministracion({ actor }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      actor.rol,
    );
  }
});

test('RF-7.8: el historial administrativo revalida los filtros fuera de HTTP', async () => {
  const contexto = armar();

  for (const [filtros, codigo] of [
    [{ estado: 'pagada' }, 'DATOS_INVALIDOS'],
    [{ conductorUsuarioId: 'no-es-uuid' }, 'DATOS_INVALIDOS'],
    [{ desde: '2026-02-30' }, 'DATOS_INVALIDOS'],
    [{ hasta: '20-11-2026' }, 'DATOS_INVALIDOS'],
    [{ limite: 0 }, 'LIMITE_INVALIDO'],
    [{ limite: 101 }, 'LIMITE_INVALIDO'],
    [{ cursor: 'abc' }, 'CURSOR_INVALIDO'],
  ]) {
    await assert.rejects(
      () => contexto.servicio.listarLiquidacionesAdministracion({
        actor: OPERADOR,
        ...filtros,
      }),
      (error) => error.codigo === codigo,
      JSON.stringify(filtros),
    );
  }
});

test('RF-7.8: el pago es simulado, idempotente y con referencia determinista', async () => {
  const contexto = armar();
  await crearOrden(contexto);
  const { liquidacion } = await crearLiquidacion(contexto);
  assert.equal(liquidacion.estado, 'pendiente');
  assert.equal(liquidacion.referencia, null);
  assert.equal(liquidacion.liquidadaEn, null);
  assert.equal(liquidacion.liquidadaPor, null);

  const pagada = await contexto.servicio.liquidarLiquidacion({
    actor: OPERADOR,
    liquidacionId: liquidacion.id,
  });
  assert.equal(pagada.liquidacion.estado, 'liquidada');
  assert.equal(pagada.liquidacion.referencia, `sim-liq-${liquidacion.id}`);
  assert.equal(pagada.liquidacion.liquidadaPor, OPERADOR.id);
  assert.ok(pagada.liquidacion.liquidadaEn instanceof Date);
  assert.equal(
    pagada.liquidacion.actualizadoEn.getTime(),
    pagada.liquidacion.liquidadaEn.getTime(),
  );

  // Pagar de nuevo devuelve la misma fila, sin pisar fecha ni actor originales.
  contexto.reloj.avanzar(60_000);
  const repetida = await contexto.servicio.liquidarLiquidacion({
    actor: ADMINISTRADOR,
    liquidacionId: liquidacion.id,
  });
  assert.deepEqual(repetida.liquidacion, pagada.liquidacion);

  // Dos pagos concurrentes no producen dos asientos: gana el primero y ambos devuelven lo mismo.
  await crearOrden(contexto, {
    capturadoEn: '2026-11-21T10:00:00.000Z',
  });
  const segunda = await crearLiquidacion(contexto, {
    desde: '2026-11-21', hasta: '2026-11-21',
  });
  const [uno, dos] = await Promise.all([
    contexto.servicio.liquidarLiquidacion({
      actor: OPERADOR, liquidacionId: segunda.liquidacion.id,
    }),
    contexto.servicio.liquidarLiquidacion({
      actor: ADMINISTRADOR, liquidacionId: segunda.liquidacion.id,
    }),
  ]);
  assert.deepEqual(uno.liquidacion, dos.liquidacion);
  assert.equal(uno.liquidacion.referencia, `sim-liq-${segunda.liquidacion.id}`);

  await assert.rejects(
    () => contexto.servicio.liquidarLiquidacion({
      actor: OPERADOR, liquidacionId: randomUUID(),
    }),
    codigoEsperado('LIQUIDACION_NO_ENCONTRADA', 404),
  );
});

test('RF-7.8 y RF-7.5: una orden liquidada no admite reintegro', async () => {
  const contexto = armar();
  const orden = await crearOrden(contexto, { importeCentavos: 1_000 });
  const { liquidacion } = await crearLiquidacion(contexto);

  await assert.rejects(
    () => contexto.servicio.reintegrarOrden({
      actor: OPERADOR,
      ordenId: orden.id,
      importe: 1,
      motivo: 'Intento de reintegro sobre una orden ya liquidada.',
    }),
    codigoEsperado('ORDEN_EN_LIQUIDACION', 409),
  );

  // El adaptador de órdenes repite la comprobación dentro de su sección crítica: aunque el
  // servicio no la hubiera visto, el reintegro tampoco puede escribir.
  await assert.rejects(
    () => contexto.repositorioOrdenes.reintegrar({
      ordenId: orden.id,
      importeCentavos: 100,
      motivo: 'Reintegro directo al adaptador.',
      actorUsuarioId: OPERADOR.id,
      referencia: `sim-ref-${randomUUID()}`,
      ahora: new Date(),
    }),
    codigoEsperado('ORDEN_EN_LIQUIDACION', 409),
  );

  const guardada = await contexto.repositorioOrdenes.buscar(orden.id);
  assert.equal(guardada.reintegradoCentavos, 0);
  assert.equal(guardada.estado, 'capturada');
  assert.equal(
    (await contexto.repositorioOrdenes.listarOperaciones(orden.id))
      .filter((operacion) => operacion.tipo === 'reintegro').length,
    0,
  );

  const detalle = await contexto.servicio.obtenerLiquidacion({
    actor: CHOFER,
    liquidacionId: liquidacion.id,
  });
  assert.equal(detalle.liquidacion.id, liquidacion.id);
  assert.equal(detalle.ordenes.length, 1);
});

test('RF-7.8: las vistas públicas no exponen datos internos ni de pasarela', async () => {
  const contexto = armar();
  await crearOrden(contexto);
  const { liquidacion, lineas } = await crearLiquidacion(contexto);

  assert.deepEqual(Object.keys(liquidacion).sort(), CAMPOS_LIQUIDACION);
  assert.deepEqual(Object.keys(lineas[0]).sort(), CAMPOS_LINEA);

  const serializado = JSON.stringify({ liquidacion, lineas });
  for (const prohibido of ['detalle', 'token', 'pan', 'cvv', 'reintegradoCentavos', 'parametros']) {
    assert.equal(
      serializado.includes(prohibido),
      false,
      `la vista pública no debe incluir ${prohibido}`,
    );
  }
  assert.equal(liquidacion.desde, '2026-11-20');
  assert.equal(liquidacion.hasta, '2026-11-20');
});

test('RF-7.8: el período y el conductor se validan antes de tocar persistencia', async () => {
  const contexto = armar();

  for (const desde of ['2026-02-30', '2026-13-01', '21-11-2026', '2026-1-1', '', null]) {
    await assert.rejects(
      () => contexto.servicio.crearLiquidacion({
        actor: OPERADOR,
        conductorUsuarioId: CHOFER.id,
        desde,
        hasta: '2026-11-20',
      }),
      codigoEsperado('PERIODO_INVALIDO', 400),
      String(desde),
    );
  }
  await assert.rejects(
    () => contexto.servicio.crearLiquidacion({
      actor: OPERADOR,
      conductorUsuarioId: CHOFER.id,
      desde: '2026-11-21',
      hasta: '2026-11-20',
    }),
    codigoEsperado('PERIODO_INVALIDO', 400),
  );
  await assert.rejects(
    () => contexto.servicio.crearLiquidacion({
      actor: OPERADOR,
      conductorUsuarioId: 'no-es-uuid',
      desde: '2026-11-20',
      hasta: '2026-11-20',
    }),
    codigoEsperado('DATO_TARIFA_INVALIDO', 400),
  );

  // El tope es 366 días inclusivos; un día más se rechaza antes de consultar candidatas.
  assert.deepEqual(periodoLiquidacion('2026-01-01', '2027-01-01'), {
    desde: '2026-01-01',
    hasta: '2027-01-01',
  });
  assert.throws(
    () => periodoLiquidacion('2026-01-01', '2027-01-02'),
    (error) => error.codigo === 'PERIODO_INVALIDO' && error.estadoHttp === 400,
  );
  assert.throws(
    () => netoLiquidadoCentavos({
      importeCentavos: 10.5, netoCentavos: 8, reintegradoCentavos: 0,
    }),
    (error) => error.codigo === 'DATO_TARIFA_INVALIDO' && error.estadoHttp === 400,
  );
});

test('RF-7.8: sin repositorio de liquidaciones la operación responde 503', async () => {
  const servicio = crearServicioTarifas({
    repositorio: crearRepositorioTarifasMemoria(),
    repositorioOrdenes: crearRepositorioOrdenesMemoria(),
    reloj: { ahora: () => new Date() },
    cotizacionTtlMs: 600_000,
  });

  await assert.rejects(
    () => servicio.crearLiquidacion({
      actor: OPERADOR,
      conductorUsuarioId: CHOFER.id,
      desde: '2026-11-20',
      hasta: '2026-11-20',
    }),
    codigoEsperado('TARIFA_NO_DISPONIBLE', 503),
  );
  await assert.rejects(
    () => servicio.obtenerLiquidacion({ actor: CHOFER, liquidacionId: randomUUID() }),
    codigoEsperado('TARIFA_NO_DISPONIBLE', 503),
  );
  await assert.rejects(
    () => servicio.listarLiquidacionesAdministracion({ actor: OPERADOR }),
    codigoEsperado('TARIFA_NO_DISPONIBLE', 503),
  );
});
