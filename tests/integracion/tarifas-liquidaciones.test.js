import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion, registrarYEntrar } from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';
import { OrdenCobro } from '../../src/dominio/tarifas/modelos.js';

const CAMPOS_LIQUIDACION = [
  'actualizadoEn', 'cantidadOrdenes', 'comision', 'conductorUsuarioId', 'creadoEn',
  'creadoPor', 'desde', 'estado', 'hasta', 'id', 'liquidadaEn', 'liquidadaPor', 'moneda',
  'referencia', 'totalBruto', 'totalNeto',
];
const CAMPOS_LINEA = [
  'capturadoEn', 'comision', 'id', 'importe', 'liquidacionId', 'moneda', 'neto', 'ordenId',
  'viajeId',
];

function hoyUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function registrarMetodo(app, token) {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: { token: 'tok_visa_4242', alias: 'Personal' },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.metodo;
}

/**
 * Flujo completo por HTTP: viaje asignado, cobro capturado al finalizar y orden resultante.
 * El método de pago se registra antes de finalizar para que M6 dispare la captura automática.
 */
async function viajeConOrdenCapturada(app, { pasajero } = {}) {
  const datos = await viajeAsignado(app, pasajero ? { pasajero } : {});
  await registrarMetodo(app, datos.cliente.token);
  await iniciarViaje(app, datos);

  const finalizacion = await peticion(app.baseUrl, `/viajes/${datos.viaje.id}/finalizacion`, {
    method: 'POST',
    token: datos.conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));

  const ordenes = await peticion(app.baseUrl, `/tarifas/viajes/${datos.viaje.id}`, {
    token: datos.cliente.token,
  });
  assert.equal(ordenes.estado, 200, JSON.stringify(ordenes.cuerpo));
  assert.equal(ordenes.cuerpo.ordenes.length, 1);
  const [orden] = ordenes.cuerpo.ordenes;
  assert.equal(orden.estado, 'capturada', 'el viaje debe dejar una orden capturada');
  return { ...datos, orden, metodo: ordenes.cuerpo };
}

function crearLiquidacion(app, token, body, clave) {
  return peticion(app.baseUrl, '/admin/tarifas/liquidaciones', {
    method: 'POST',
    token,
    body,
    headers: clave ? { 'idempotency-key': clave } : {},
  });
}

function listarAdministracion(app, token, consulta = '') {
  return peticion(app.baseUrl, `/admin/tarifas/liquidaciones${consulta}`, { token });
}

function pagarLiquidacion(app, token, liquidacionId, clave) {
  return peticion(app.baseUrl, `/admin/tarifas/liquidaciones/${liquidacionId}/pago`, {
    method: 'POST',
    token,
    body: {},
    headers: clave ? { 'idempotency-key': clave } : {},
  });
}

/** Orden capturada adicional del mismo conductor, sin pasar por un segundo viaje HTTP. */
async function ordenCapturadaAdicional(app, { cliente, conductor }) {
  const instante = new Date();
  const creada = await app.repositorios.ordenes.crearSiFalta(new OrdenCobro({
    id: randomUUID(),
    usuarioId: cliente.usuario.id,
    conductorUsuarioId: conductor.usuario.id,
    viajeId: randomUUID(),
    reservaId: null,
    cotizacionId: null,
    tipo: 'viaje',
    estado: 'capturada',
    importeCentavos: 100_000,
    moneda: 'ARS',
    comisionCentavos: 20_000,
    netoCentavos: 80_000,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1 },
    motivoEstado: null,
    creadoEn: instante,
    actualizadoEn: instante,
    capturadoEn: instante,
  }));
  assert.ok(creada, 'la orden adicional debe crearse');
  return creada;
}

test('el alta de liquidación respeta la clave de negocio y la Idempotency-Key', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const { cliente, conductor, orden } = await viajeConOrdenCapturada(app);
  const hoy = hoyUtc();
  const cuerpo = { conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: hoy };
  const clave = `liq-${randomUUID()}`;

  const primera = await crearLiquidacion(app, operador.token, cuerpo, clave);
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
  assert.equal(primera.encabezados.get('idempotent-replayed'), null);
  assert.deepEqual(
    Object.keys(primera.cuerpo).sort(),
    ['creada', 'liquidacion', 'ordenes'],
  );
  assert.equal(primera.cuerpo.creada, true);

  const { liquidacion, ordenes } = primera.cuerpo;
  assert.deepEqual(Object.keys(liquidacion).sort(), CAMPOS_LIQUIDACION);
  assert.equal(liquidacion.conductorUsuarioId, conductor.usuario.id);
  assert.equal(liquidacion.desde, hoy);
  assert.equal(liquidacion.hasta, hoy);
  assert.equal(liquidacion.estado, 'pendiente');
  assert.equal(liquidacion.moneda, 'ARS');
  assert.equal(liquidacion.totalBruto, 2_035);
  assert.equal(liquidacion.comision, 407);
  assert.equal(liquidacion.totalNeto, 1_628);
  assert.equal(liquidacion.cantidadOrdenes, 1);
  assert.equal(liquidacion.referencia, null);
  assert.equal(liquidacion.creadoPor, operador.usuario.id);
  assert.equal(liquidacion.liquidadaEn, null);
  assert.equal(liquidacion.liquidadaPor, null);

  assert.equal(ordenes.length, 1);
  const [linea] = ordenes;
  assert.deepEqual(Object.keys(linea).sort(), CAMPOS_LINEA);
  assert.equal(linea.liquidacionId, liquidacion.id);
  assert.equal(linea.ordenId, orden.id);
  assert.equal(linea.viajeId, orden.viajeId);
  assert.equal(linea.importe, 2_035);
  assert.equal(linea.comision, 407);
  assert.equal(linea.neto, 1_628);
  assert.equal(linea.comision + linea.neto, linea.importe);
  assert.equal(
    ordenes.reduce((total, item) => total + item.importe, 0),
    liquidacion.totalBruto,
  );
  assert.equal(
    ordenes.reduce((total, item) => total + item.comision, 0),
    liquidacion.comision,
  );
  assert.equal(
    ordenes.reduce((total, item) => total + item.neto, 0),
    liquidacion.totalNeto,
  );

  // Misma clave y mismo cuerpo: replay exacto sin crear otra liquidación.
  const replay = await crearLiquidacion(app, operador.token, cuerpo, clave);
  assert.equal(replay.estado, 201, JSON.stringify(replay.cuerpo));
  assert.equal(replay.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(replay.cuerpo, primera.cuerpo);

  // Otra clave con la misma clave de negocio: 200 y `creada: false`, sin recálculo.
  const existente = await crearLiquidacion(
    app, operador.token, cuerpo, `liq-${randomUUID()}`,
  );
  assert.equal(existente.estado, 200, JSON.stringify(existente.cuerpo));
  assert.equal(existente.cuerpo.creada, false);
  assert.equal(existente.cuerpo.liquidacion.id, liquidacion.id);
  assert.deepEqual(existente.cuerpo.ordenes, ordenes);

  const listado = await listarAdministracion(app, operador.token);
  assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
  assert.equal(listado.cuerpo.total, 1);

  // Una orden nueva dentro de la ventana hace visible el solapamiento en el adaptador.
  await ordenCapturadaAdicional(app, { cliente, conductor });
  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const solapada = await crearLiquidacion(app, operador.token, {
    conductorUsuarioId: conductor.usuario.id,
    desde: ayer,
    hasta: hoy,
  }, `liq-${randomUUID()}`);
  assert.equal(solapada.estado, 409, JSON.stringify(solapada.cuerpo));
  assert.equal(solapada.cuerpo.error.codigo, 'PERIODO_SOLAPADO');
  assert.equal(solapada.cuerpo.liquidacion, undefined);

  // Un período sin órdenes del conductor no crea una liquidación vacía.
  const sinOrdenes = await crearLiquidacion(app, operador.token, {
    conductorUsuarioId: conductor.usuario.id,
    desde: '1999-01-01',
    hasta: '1999-01-01',
  }, `liq-${randomUUID()}`);
  assert.equal(sinOrdenes.estado, 409, JSON.stringify(sinOrdenes.cuerpo));
  assert.equal(sinOrdenes.cuerpo.error.codigo, 'SIN_ORDENES_LIQUIDABLES');

  // Cuerpo, fechas y UUID inválidos se rechazan antes de escribir.
  for (const [nombre, body, codigos] of [
    ['rango invertido', {
      conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: '1999-01-01',
    }, ['PERIODO_INVALIDO']],
    ['fecha inexistente', {
      conductorUsuarioId: conductor.usuario.id, desde: '2026-02-30', hasta: '2026-02-30',
    }, ['PERIODO_INVALIDO', 'DATOS_INVALIDOS']],
    ['desde mal formada', {
      conductorUsuarioId: conductor.usuario.id, desde: '21-11-2026', hasta: hoy,
    }, ['DATOS_INVALIDOS']],
    ['conductor no UUID', {
      conductorUsuarioId: 'no-es-uuid', desde: hoy, hasta: hoy,
    }, ['DATOS_INVALIDOS']],
    ['campo desconocido', {
      conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: hoy, estado: 'liquidada',
    }, ['DATOS_INVALIDOS']],
    ['actor en el cuerpo', {
      conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: hoy,
      creadoPor: randomUUID(),
    }, ['DATOS_INVALIDOS']],
  ]) {
    const respuesta = await crearLiquidacion(
      app, operador.token, body, `liq-${randomUUID()}`,
    );
    assert.equal(respuesta.estado, 400, `${nombre}: ${JSON.stringify(respuesta.cuerpo)}`);
    assert.ok(codigos.includes(respuesta.cuerpo.error.codigo), `${nombre}: ${respuesta.cuerpo.error.codigo}`);
    assert.equal(respuesta.cuerpo.liquidacion, undefined, nombre);
  }

  const final = await listarAdministracion(app, operador.token);
  assert.equal(final.cuerpo.total, 1, 'ninguna petición inválida debe crear otra liquidación');
});

test('los listados administrativos filtran, paginan y no mezclan conductores', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const administrador = await sesionAdministrador(app);
  const primero = await viajeConOrdenCapturada(app);
  const segundo = await viajeConOrdenCapturada(app);
  const hoy = hoyUtc();

  const liquidacionPrimero = (await crearLiquidacion(app, operador.token, {
    conductorUsuarioId: primero.conductor.usuario.id, desde: hoy, hasta: hoy,
  })).cuerpo.liquidacion;
  const liquidacionSegundo = (await crearLiquidacion(app, administrador.token, {
    conductorUsuarioId: segundo.conductor.usuario.id, desde: hoy, hasta: hoy,
  })).cuerpo.liquidacion;

  const todas = await listarAdministracion(app, operador.token);
  assert.equal(todas.estado, 200, JSON.stringify(todas.cuerpo));
  assert.deepEqual(
    Object.keys(todas.cuerpo).sort(),
    ['liquidaciones', 'siguienteCursor', 'total'],
  );
  assert.equal(todas.cuerpo.total, 2);
  assert.equal(todas.cuerpo.siguienteCursor, null);
  assert.deepEqual(
    todas.cuerpo.liquidaciones.map((item) => item.id).sort(),
    [liquidacionPrimero.id, liquidacionSegundo.id].sort(),
  );
  for (const item of todas.cuerpo.liquidaciones) {
    assert.deepEqual(Object.keys(item).sort(), CAMPOS_LIQUIDACION);
  }

  const porConductor = await listarAdministracion(
    app, operador.token, `?conductorUsuarioId=${primero.conductor.usuario.id}`,
  );
  assert.equal(porConductor.estado, 200, JSON.stringify(porConductor.cuerpo));
  assert.equal(porConductor.cuerpo.total, 1);
  assert.equal(porConductor.cuerpo.liquidaciones[0].id, liquidacionPrimero.id);

  const sinLiquidaciones = await listarAdministracion(
    app, operador.token, `?conductorUsuarioId=${randomUUID()}`,
  );
  assert.deepEqual(sinLiquidaciones.cuerpo, {
    liquidaciones: [], siguienteCursor: null, total: 0,
  });

  const pendientes = await listarAdministracion(app, operador.token, '?estado=pendiente');
  assert.equal(pendientes.estado, 200, JSON.stringify(pendientes.cuerpo));
  assert.equal(pendientes.cuerpo.total, 2);

  const pago = await pagarLiquidacion(
    app, operador.token, liquidacionPrimero.id, `pago-${randomUUID()}`,
  );
  assert.equal(pago.estado, 200, JSON.stringify(pago.cuerpo));
  assert.equal(pago.cuerpo.liquidacion.estado, 'liquidada');

  const liquidadas = await listarAdministracion(app, operador.token, '?estado=liquidada');
  assert.equal(liquidadas.estado, 200, JSON.stringify(liquidadas.cuerpo));
  assert.equal(liquidadas.cuerpo.total, 1);
  assert.equal(liquidadas.cuerpo.liquidaciones[0].id, liquidacionPrimero.id);

  // Ventana inclusiva en UTC sobre `creadoEn`.
  assert.equal(
    (await listarAdministracion(app, operador.token, '?desde=2020-01-01&hasta=2099-12-31'))
      .cuerpo.total,
    2,
  );
  assert.deepEqual(
    (await listarAdministracion(app, operador.token, '?hasta=2020-01-01')).cuerpo,
    { liquidaciones: [], siguienteCursor: null, total: 0 },
  );
  assert.deepEqual(
    (await listarAdministracion(app, operador.token, '?desde=2099-01-01')).cuerpo,
    { liquidaciones: [], siguienteCursor: null, total: 0 },
  );

  // Paginación por desplazamiento: dos páginas de una, total siempre dos.
  const primeraPagina = await listarAdministracion(app, operador.token, '?limite=1');
  assert.equal(primeraPagina.estado, 200, JSON.stringify(primeraPagina.cuerpo));
  assert.equal(primeraPagina.cuerpo.total, 2);
  assert.equal(primeraPagina.cuerpo.liquidaciones.length, 1);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '1');

  const segundaPagina = await listarAdministracion(
    app, operador.token, '?limite=1&cursor=1',
  );
  assert.equal(segundaPagina.estado, 200);
  assert.equal(segundaPagina.cuerpo.total, 2);
  assert.equal(segundaPagina.cuerpo.liquidaciones.length, 1);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);
  assert.notEqual(
    segundaPagina.cuerpo.liquidaciones[0].id,
    primeraPagina.cuerpo.liquidaciones[0].id,
  );
  assert.deepEqual(
    [
      primeraPagina.cuerpo.liquidaciones[0].id,
      segundaPagina.cuerpo.liquidaciones[0].id,
    ].sort(),
    [liquidacionPrimero.id, liquidacionSegundo.id].sort(),
  );

  // El conductor sólo ve las propias; el personal y otro conductor no.
  const propiasPrimero = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: primero.conductor.token,
  });
  assert.equal(propiasPrimero.estado, 200, JSON.stringify(propiasPrimero.cuerpo));
  assert.deepEqual(
    Object.keys(propiasPrimero.cuerpo).sort(),
    ['liquidaciones', 'siguienteCursor', 'total'],
  );
  assert.equal(propiasPrimero.cuerpo.total, 1);
  assert.equal(propiasPrimero.cuerpo.liquidaciones[0].id, liquidacionPrimero.id);

  const propiasSegundo = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: segundo.conductor.token,
  });
  assert.equal(propiasSegundo.estado, 200);
  assert.equal(propiasSegundo.cuerpo.total, 1);
  assert.equal(propiasSegundo.cuerpo.liquidaciones[0].id, liquidacionSegundo.id);

  const ajeno = await registrarYEntrar(app, {
    email: `chofer-sin-liquidaciones-${randomUUID()}@test.local`, rol: 'chofer',
  });
  const sinPropias = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: ajeno.token,
  });
  assert.equal(sinPropias.estado, 200);
  assert.deepEqual(sinPropias.cuerpo, { liquidaciones: [], siguienteCursor: null, total: 0 });

  for (const [actor, nombre] of [[operador, 'operador'], [administrador, 'administrador']]) {
    const denegado = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
      token: actor.token,
    });
    assert.equal(denegado.estado, 403, nombre);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(denegado.cuerpo.liquidaciones, undefined, nombre);
  }

  // Detalle: dueño y personal; otro conductor no lo ve.
  const detalle = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacionPrimero.id}`, {
      token: primero.conductor.token,
    },
  );
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
  assert.deepEqual(Object.keys(detalle.cuerpo).sort(), ['liquidacion', 'ordenes']);
  assert.equal(detalle.cuerpo.liquidacion.id, liquidacionPrimero.id);
  assert.equal(detalle.cuerpo.ordenes.length, 1);
  assert.deepEqual(Object.keys(detalle.cuerpo.ordenes[0]).sort(), CAMPOS_LINEA);

  for (const [actor, nombre] of [[operador, 'operador'], [administrador, 'administrador']]) {
    const lectura = await peticion(
      app.baseUrl, `/tarifas/liquidaciones/${liquidacionPrimero.id}`, {
        token: actor.token,
      },
    );
    assert.equal(lectura.estado, 200, nombre);
    assert.deepEqual(lectura.cuerpo, detalle.cuerpo, nombre);
  }

  const conductorAjeno = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacionPrimero.id}`, {
      token: segundo.conductor.token,
    },
  );
  assert.equal(conductorAjeno.estado, 403);
  assert.equal(conductorAjeno.cuerpo.error.codigo, 'LIQUIDACION_AJENA');
  assert.equal(conductorAjeno.cuerpo.liquidacion, undefined);

  // Un UUID inválido y un recurso inexistente.
  for (const idInvalido of ['no-es-uuid', '__proto__', encodeURIComponent("' OR 1=1 --")]) {
    const invalido = await peticion(app.baseUrl, `/tarifas/liquidaciones/${idInvalido}`, {
      token: primero.conductor.token,
    });
    assert.equal(invalido.estado, 400, idInvalido);
    assert.equal(invalido.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
    assert.equal(invalido.cuerpo.liquidacion, undefined, idInvalido);
  }

  const inexistente = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${randomUUID()}`, { token: operador.token },
  );
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'LIQUIDACION_NO_ENCONTRADA');

  // Filtros y paginación inválidos se rechazan en el borde.
  for (const [nombre, consulta, codigos] of [
    ['conductor no UUID', '?conductorUsuarioId=no-es-uuid', ['DATOS_INVALIDOS']],
    ['estado desconocido', '?estado=inventado', ['DATOS_INVALIDOS']],
    ['desde mal formada', '?desde=2026-13-01', ['DATOS_INVALIDOS']],
    ['fecha inexistente', '?desde=2026-02-30', ['DATOS_INVALIDOS']],
    ['límite cero', '?limite=0', ['LIMITE_INVALIDO']],
    ['límite excesivo', '?limite=101', ['LIMITE_INVALIDO']],
    ['límite no numérico', '?limite=abc', ['DATOS_INVALIDOS']],
    ['cursor con letras', '?cursor=abc', ['CURSOR_INVALIDO']],
    ['campo desconocido', '?otro=1', ['DATOS_INVALIDOS']],
    ['inyección en conductor', `?conductorUsuarioId=${encodeURIComponent("' OR 1=1 --")}`,
      ['DATOS_INVALIDOS']],
  ]) {
    const invalido = await listarAdministracion(app, operador.token, consulta);
    assert.equal(invalido.estado, 400, `${nombre}: ${JSON.stringify(invalido.cuerpo)}`);
    assert.ok(
      codigos.includes(invalido.cuerpo.error.codigo),
      `${nombre}: ${invalido.cuerpo.error.codigo}`,
    );
    assert.equal(invalido.cuerpo.liquidaciones, undefined, nombre);
  }

  // El listado no publica el detalle interno ni datos de pago.
  const serializado = JSON.stringify([todas.cuerpo, detalle.cuerpo, propiasPrimero.cuerpo]);
  for (const prohibido of [
    'detalle', 'actorUsuarioId', 'tok_visa_4242', 'sim-visa-4242', '4111111111111111',
    'cvv', 'hashContrasena', 'contrasena', primero.cliente.email,
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('el pago de una liquidación es simulado e idempotente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const { conductor } = await viajeConOrdenCapturada(app);
  const hoy = hoyUtc();
  const liquidacion = (await crearLiquidacion(app, operador.token, {
    conductorUsuarioId: conductor.usuario.id, desde: hoy, hasta: hoy,
  })).cuerpo.liquidacion;
  assert.equal(liquidacion.estado, 'pendiente');

  const clave = `pago-${randomUUID()}`;
  const primera = await pagarLiquidacion(app, operador.token, liquidacion.id, clave);
  assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
  assert.deepEqual(Object.keys(primera.cuerpo), ['liquidacion']);
  assert.equal(primera.cuerpo.liquidacion.estado, 'liquidada');
  assert.equal(primera.cuerpo.liquidacion.referencia, `sim-liq-${liquidacion.id}`);
  assert.equal(primera.cuerpo.liquidacion.liquidadaPor, operador.usuario.id);
  assert.ok(primera.cuerpo.liquidacion.liquidadaEn);
  assert.equal(primera.cuerpo.liquidacion.totalNeto, 1_628);

  const replay = await pagarLiquidacion(app, operador.token, liquidacion.id, clave);
  assert.equal(replay.estado, 200);
  assert.equal(replay.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(replay.cuerpo, primera.cuerpo);

  // Otra clave no reescribe la referencia ni la fecha originales.
  const otraClave = await pagarLiquidacion(
    app, operador.token, liquidacion.id, `pago-${randomUUID()}`,
  );
  assert.equal(otraClave.estado, 200, JSON.stringify(otraClave.cuerpo));
  assert.deepEqual(otraClave.cuerpo.liquidacion, primera.cuerpo.liquidacion);
  assert.equal(otraClave.encabezados.get('idempotent-replayed'), null);

  const inexistente = await pagarLiquidacion(
    app, operador.token, randomUUID(), `pago-${randomUUID()}`,
  );
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'LIQUIDACION_NO_ENCONTRADA');

  const invalido = await peticion(
    app.baseUrl, '/admin/tarifas/liquidaciones/no-es-uuid/pago', {
      method: 'POST', token: operador.token, body: {},
    },
  );
  assert.equal(invalido.estado, 400);
  assert.equal(invalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});

test('las rutas de liquidaciones exigen sesión y el rol correcto', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const liquidacionId = randomUUID();
  const protegidas = [
    ['GET', '/tarifas/me/liquidaciones', undefined],
    ['GET', `/tarifas/liquidaciones/${liquidacionId}`, undefined],
    ['GET', '/admin/tarifas/liquidaciones', undefined],
    ['POST', '/admin/tarifas/liquidaciones', {
      conductorUsuarioId: randomUUID(), desde: hoyUtc(), hasta: hoyUtc(),
    }],
    ['POST', `/admin/tarifas/liquidaciones/${liquidacionId}/pago`, {}],
  ];

  for (const [metodo, ruta, body] of protegidas) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.liquidacion, undefined, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.liquidaciones, undefined, `${metodo} ${ruta}`);
  }

  const pasajero = await sesionPasajero(app);
  const operador = await sesionOperador(app);
  const administrador = await sesionAdministrador(app);
  const conductor = await registrarYEntrar(app, {
    email: `chofer-matriz-liq-${randomUUID()}@test.local`, rol: 'chofer',
  });

  for (const [actor, nombre] of [
    [pasajero, 'pasajero'],
    [operador, 'operador'],
    [administrador, 'administrador'],
  ]) {
    const propia = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
      token: actor.token,
    });
    assert.equal(propia.estado, 403, nombre);
    assert.equal(propia.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
  }

  const propiaChofer = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: conductor.token,
  });
  assert.equal(propiaChofer.estado, 200, JSON.stringify(propiaChofer.cuerpo));

  for (const [actor, nombre] of [
    [pasajero, 'pasajero'],
    [conductor, 'chofer'],
  ]) {
    for (const [metodo, ruta, body] of [
      ['GET', '/admin/tarifas/liquidaciones', undefined],
      ['POST', '/admin/tarifas/liquidaciones', {
        conductorUsuarioId: conductor.usuario.id,
        desde: hoyUtc(),
        hasta: hoyUtc(),
      }],
      ['POST', `/admin/tarifas/liquidaciones/${liquidacionId}/pago`, {}],
    ]) {
      const respuesta = await peticion(app.baseUrl, ruta, {
        method: metodo, token: actor.token, body,
      });
      assert.equal(respuesta.estado, 403, `${nombre} ${metodo} ${ruta}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(respuesta.cuerpo.liquidacion, undefined);
      assert.equal(respuesta.cuerpo.liquidaciones, undefined);
    }
  }

  // El pasajero no llega al detalle aunque conozca el identificador: el rol se exige antes.
  const detallePasajero = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacionId}`, { token: pasajero.token },
  );
  assert.equal(detallePasajero.estado, 403);
  assert.equal(detallePasajero.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  // El personal sí llega y recibe 404 para una liquidación inexistente.
  for (const [actor, nombre] of [[operador, 'operador'], [administrador, 'administrador']]) {
    const detalle = await peticion(
      app.baseUrl, `/tarifas/liquidaciones/${liquidacionId}`, { token: actor.token },
    );
    assert.equal(detalle.estado, 404, nombre);
    assert.equal(detalle.cuerpo.error.codigo, 'LIQUIDACION_NO_ENCONTRADA', nombre);
  }
});
