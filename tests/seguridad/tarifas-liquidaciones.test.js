import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion, registrarYEntrar } from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const CAMPOS_LIQUIDACION = [
  'actualizadoEn', 'cantidadOrdenes', 'comision', 'conductorUsuarioId', 'creadoEn',
  'creadoPor', 'desde', 'estado', 'hasta', 'id', 'liquidadaEn', 'liquidadaPor', 'moneda',
  'referencia', 'totalBruto', 'totalNeto',
];

function hoyUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function registrarMetodo(app, token) {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: { token: 'tok_visa_4242' },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
}

async function viajeCapturado(app, { pasajero } = {}) {
  const datos = await viajeAsignado(app, pasajero ? { pasajero } : {});
  await registrarMetodo(app, datos.cliente.token);
  await iniciarViaje(app, datos);
  const finalizacion = await peticion(app.baseUrl, `/viajes/${datos.viaje.id}/finalizacion`, {
    method: 'POST',
    token: datos.conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
  return datos;
}

function crearLiquidacion(app, token, body, clave) {
  return peticion(app.baseUrl, '/admin/tarifas/liquidaciones', {
    method: 'POST',
    token,
    body,
    headers: clave ? { 'idempotency-key': clave } : {},
  });
}

async function liquidacionDe(app, tokenOperador, conductorUsuarioId) {
  const respuesta = await crearLiquidacion(app, tokenOperador, {
    conductorUsuarioId, desde: hoyUtc(), hasta: hoyUtc(),
  }, `liq-${randomUUID()}`);
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.liquidacion;
}

function listarAdministracion(app, token, consulta = '') {
  return peticion(app.baseUrl, `/admin/tarifas/liquidaciones${consulta}`, { token });
}

function pagarLiquidacion(app, token, liquidacionId, clave = `pago-${randomUUID()}`) {
  return peticion(app.baseUrl, `/admin/tarifas/liquidaciones/${liquidacionId}/pago`, {
    method: 'POST',
    token,
    body: {},
    headers: { 'idempotency-key': clave },
  });
}

test('las rutas de liquidaciones exigen sesión', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const liquidacionId = randomUUID();
  for (const [metodo, ruta, body] of [
    ['GET', '/tarifas/me/liquidaciones', undefined],
    ['GET', `/tarifas/liquidaciones/${liquidacionId}`, undefined],
    ['GET', '/admin/tarifas/liquidaciones', undefined],
    ['POST', '/admin/tarifas/liquidaciones', {
      conductorUsuarioId: randomUUID(), desde: hoyUtc(), hasta: hoyUtc(),
    }],
    ['POST', `/admin/tarifas/liquidaciones/${liquidacionId}/pago`, {}],
  ]) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.liquidacion, undefined, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.liquidaciones, undefined, `${metodo} ${ruta}`);
  }
});

test('sólo el chofer consulta sus liquidaciones y sólo el personal administra', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  const administrador = await sesionAdministrador(app);
  const pasajero = await sesionPasajero(app);
  const liquidacion = await liquidacionDe(app, operador.token, conductor.usuario.id);

  for (const [actor, nombre] of [
    [pasajero, 'pasajero'],
    [operador, 'operador'],
    [administrador, 'administrador'],
  ]) {
    const respuesta = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
      token: actor.token,
    });
    assert.equal(respuesta.estado, 403, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(respuesta.cuerpo.liquidaciones, undefined, nombre);
  }

  const propia = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: conductor.token,
  });
  assert.equal(propia.estado, 200, JSON.stringify(propia.cuerpo));
  assert.equal(propia.cuerpo.total, 1);

  for (const [actor, nombre] of [[pasajero, 'pasajero'], [conductor, 'chofer']]) {
    const listado = await listarAdministracion(app, actor.token);
    assert.equal(listado.estado, 403, nombre);
    assert.equal(listado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(listado.cuerpo.liquidaciones, undefined, nombre);

    const alta = await crearLiquidacion(app, actor.token, {
      conductorUsuarioId: conductor.usuario.id, desde: hoyUtc(), hasta: hoyUtc(),
    });
    assert.equal(alta.estado, 403, nombre);
    assert.equal(alta.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(alta.cuerpo.liquidacion, undefined, nombre);

    const pago = await pagarLiquidacion(app, actor.token, liquidacion.id);
    assert.equal(pago.estado, 403, nombre);
    assert.equal(pago.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(pago.cuerpo.liquidacion, undefined, nombre);
  }

  // El pasajero no llega al detalle aunque conozca el identificador.
  const detalle = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacion.id}`, { token: pasajero.token },
  );
  assert.equal(detalle.estado, 403);
  assert.equal(detalle.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  assert.equal(detalle.cuerpo.ordenes, undefined);

  // La liquidación sigue pendiente: ninguna petición denegada la modificó.
  const fila = await app.repositorios.liquidaciones.buscar(liquidacion.id);
  assert.equal(fila.estado, 'pendiente');
});

test('un conductor no puede ver el detalle ni el listado de otro', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const primero = await viajeCapturado(app);
  const segundo = await viajeCapturado(app);
  const liquidacionPrimero = await liquidacionDe(
    app, operador.token, primero.conductor.usuario.id,
  );
  const liquidacionSegundo = await liquidacionDe(
    app, operador.token, segundo.conductor.usuario.id,
  );

  const propiasPrimero = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: primero.conductor.token,
  });
  assert.equal(propiasPrimero.estado, 200, JSON.stringify(propiasPrimero.cuerpo));
  assert.equal(propiasPrimero.cuerpo.total, 1);
  assert.deepEqual(
    propiasPrimero.cuerpo.liquidaciones.map((item) => item.id),
    [liquidacionPrimero.id],
  );

  const propiasSegundo = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: segundo.conductor.token,
  });
  assert.equal(propiasSegundo.estado, 200);
  assert.equal(propiasSegundo.cuerpo.total, 1);
  assert.deepEqual(
    propiasSegundo.cuerpo.liquidaciones.map((item) => item.id),
    [liquidacionSegundo.id],
  );

  const ajena = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacionSegundo.id}`, {
      token: primero.conductor.token,
    },
  );
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'LIQUIDACION_AJENA');
  assert.equal(ajena.cuerpo.liquidacion, undefined);
  assert.equal(ajena.cuerpo.ordenes, undefined);

  // El personal sí puede leer ambas; el detalle no publica datos internos.
  for (const [actor, nombre] of [
    [operador, 'operador'],
    [await sesionAdministrador(app), 'administrador'],
  ]) {
    for (const liquidacion of [liquidacionPrimero, liquidacionSegundo]) {
      const detalle = await peticion(
        app.baseUrl, `/tarifas/liquidaciones/${liquidacion.id}`, { token: actor.token },
      );
      assert.equal(detalle.estado, 200, `${nombre} ${liquidacion.id}`);
      assert.deepEqual(Object.keys(detalle.cuerpo.liquidacion).sort(), CAMPOS_LIQUIDACION);
      assert.equal(detalle.cuerpo.liquidacion.id, liquidacion.id);
      assert.equal(detalle.cuerpo.ordenes.length, 1);
    }
  }
});

test('los identificadores con forma de inyección se rechazan sin tocar el esquema', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  const liquidacion = await liquidacionDe(app, operador.token, conductor.usuario.id);

  const inyecciones = [
    '__proto__',
    'constructor',
    'prototype',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.liquidaciones;--'),
    encodeURIComponent('" OR ""="'),
  ];

  for (const valor of inyecciones) {
    const detalle = await peticion(app.baseUrl, `/tarifas/liquidaciones/${valor}`, {
      token: conductor.token,
    });
    assert.equal(detalle.estado, 400, `detalle ${valor}`);
    assert.equal(detalle.cuerpo.error.codigo, 'DATOS_INVALIDOS', `detalle ${valor}`);
    assert.equal(detalle.cuerpo.liquidacion, undefined, `detalle ${valor}`);

    for (const consulta of [
      `?conductorUsuarioId=${valor}`,
      `?estado=${valor}`,
      `?desde=${valor}`,
    ]) {
      const listado = await listarAdministracion(app, operador.token, consulta);
      assert.equal(listado.estado, 400, `listado ${consulta}`);
      assert.equal(listado.cuerpo.error.codigo, 'DATOS_INVALIDOS', `listado ${consulta}`);
      assert.equal(listado.cuerpo.liquidaciones, undefined, `listado ${consulta}`);
    }

    const alta = await crearLiquidacion(app, operador.token, {
      conductorUsuarioId: valor, desde: hoyUtc(), hasta: hoyUtc(),
    });
    assert.equal(alta.estado, 400, `alta ${valor}`);
    assert.equal(alta.cuerpo.error.codigo, 'DATOS_INVALIDOS', `alta ${valor}`);
    assert.equal(alta.cuerpo.liquidacion, undefined, `alta ${valor}`);

    const pago = await pagarLiquidacion(app, operador.token, valor);
    assert.equal(pago.estado, 400, `pago ${valor}`);
    assert.equal(pago.cuerpo.error.codigo, 'DATOS_INVALIDOS', `pago ${valor}`);
    assert.equal(pago.cuerpo.liquidacion, undefined, `pago ${valor}`);
  }

  // El esquema sigue operativo y la liquidación no cambió.
  const detalle = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacion.id}`, { token: operador.token },
  );
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.liquidacion.estado, 'pendiente');
  assert.equal(detalle.cuerpo.liquidacion.referencia, null);
});

test('el cuerpo y la query rechazan campos desconocidos y claves de prototipo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  const base = { conductorUsuarioId: conductor.usuario.id, desde: hoyUtc(), hasta: hoyUtc() };

  const contaminado = JSON.parse(
    `{"conductorUsuarioId":${JSON.stringify(conductor.usuario.id)},` +
    `"desde":${JSON.stringify(hoyUtc())},"hasta":${JSON.stringify(hoyUtc())},` +
    `"__proto__":{"rol":"administrador"}}`,
  );
  for (const [nombre, body] of [
    ['__proto__', contaminado],
    ['constructor.prototype', {
      ...base, constructor: { prototype: { rol: 'administrador' } },
    }],
    ['actor', { ...base, actorUsuarioId: randomUUID() }],
    ['creadoPor', { ...base, creadoPor: randomUUID() }],
    ['estado inicial', { ...base, estado: 'liquidada' }],
    ['importe', { ...base, totalNeto: 999_999 }],
    ['liquidacionId', { ...base, liquidacionId: randomUUID() }],
    ['conductor snake_case', {
      conductor_usuario_id: conductor.usuario.id, desde: hoyUtc(), hasta: hoyUtc(),
    }],
  ]) {
    const alta = await crearLiquidacion(app, operador.token, body);
    assert.equal(alta.estado, 400, nombre);
    assert.equal(alta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(alta.cuerpo.liquidacion, undefined, nombre);
  }

  for (const consulta of [
    '?__proto__=x',
    '?constructor=prototype',
    '?conductorUsuarioId[__proto__]=x',
    '?otro=1',
  ]) {
    const listado = await listarAdministracion(app, operador.token, consulta);
    assert.equal(listado.estado, 400, consulta);
    assert.equal(listado.cuerpo.error.codigo, 'DATOS_INVALIDOS', consulta);
    assert.equal(listado.cuerpo.liquidaciones, undefined, consulta);
  }

  const propias = await peticion(
    app.baseUrl, '/tarifas/me/liquidaciones?__proto__=x', { token: conductor.token },
  );
  assert.equal(propias.estado, 400);
  assert.equal(propias.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});

test('las respuestas de liquidaciones no filtran tokens, PAN ni datos internos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const { cliente, conductor } = await viajeCapturado(app);
  const liquidacion = await liquidacionDe(app, operador.token, conductor.usuario.id);
  const detalle = await peticion(
    app.baseUrl, `/tarifas/liquidaciones/${liquidacion.id}`, {
      token: conductor.token,
    },
  );
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));

  const listado = await listarAdministracion(app, operador.token);
  assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));

  const pago = await pagarLiquidacion(app, operador.token, liquidacion.id);
  assert.equal(pago.estado, 200, JSON.stringify(pago.cuerpo));

  const serializado = JSON.stringify([detalle.cuerpo, listado.cuerpo, pago.cuerpo]);
  for (const prohibido of [
    'tok_visa_4242', 'sim-visa-4242', '4111111111111111', 'cvv', 'pan',
    'hashContrasena', 'contrasena', 'authorization', cliente.email,
    'actorUsuarioId', '"detalle"', 'reintegradoCentavos',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
  assert.equal(detalle.cuerpo.ordenes[0].reintegrado, undefined);
});

test('un usuario bloqueado no puede consultar ni pagar liquidaciones', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const administrador = await sesionAdministrador(app);
  const operador = await sesionOperador(app);
  const { conductor } = await viajeCapturado(app);
  const liquidacion = await liquidacionDe(app, operador.token, conductor.usuario.id);

  async function bloquear(usuarioId) {
    const respuesta = await peticion(
      app.baseUrl, `/auth/usuarios/${usuarioId}/estado`, {
        method: 'PATCH', token: administrador.token, body: { estado: 'bloqueado' },
      },
    );
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  }

  await bloquear(conductor.usuario.id);
  const propia = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: conductor.token,
  });
  assert.equal(propia.estado, 401);
  assert.equal(propia.cuerpo.liquidaciones, undefined);

  await bloquear(operador.usuario.id);
  const listado = await listarAdministracion(app, operador.token);
  assert.equal(listado.estado, 401);
  assert.equal(listado.cuerpo.liquidaciones, undefined);

  const pago = await pagarLiquidacion(app, operador.token, liquidacion.id);
  assert.equal(pago.estado, 401);
  assert.equal(pago.cuerpo.liquidacion, undefined);

  // La liquidación sigue pendiente: el bloqueo no ejecutó ningún efecto.
  const fila = await app.repositorios.liquidaciones.buscar(liquidacion.id);
  assert.equal(fila.estado, 'pendiente');
  assert.equal(fila.referencia, null);
});

test('un conductor recién registrado no descubre liquidaciones ajenas por la lista', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const { conductor } = await viajeCapturado(app);
  await liquidacionDe(app, operador.token, conductor.usuario.id);

  const nuevo = await registrarYEntrar(app, {
    email: `chofer-nuevo-${randomUUID()}@test.local`, rol: 'chofer',
  });
  const lista = await peticion(app.baseUrl, '/tarifas/me/liquidaciones', {
    token: nuevo.token,
  });
  assert.equal(lista.estado, 200);
  assert.deepEqual(lista.cuerpo, { liquidaciones: [], siguienteCursor: null, total: 0 });
});
