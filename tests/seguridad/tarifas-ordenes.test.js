import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import {
  iniciarViaje, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

async function sesion(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso, email };
}

async function finalizarViaje(app, { cliente, conductor, viaje }) {
  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST',
    token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
}

async function registrarMetodo(app, token, tokenPago = 'tok_visa_4242') {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: { token: tokenPago },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.metodo;
}

function pagar(app, token, ordenId, body) {
  return peticion(app.baseUrl, `/tarifas/me/ordenes/${ordenId}/pago`, {
    method: 'POST', token, body,
  });
}

test('las rutas de órdenes exigen sesión y respetan el rol de cada operación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const ordenId = randomUUID();
  const viajeId = randomUUID();
  const rutas = [
    ['GET', `/tarifas/viajes/${viajeId}`, undefined],
    ['GET', '/tarifas/me/pagos', undefined],
    ['GET', `/tarifas/ordenes/${ordenId}`, undefined],
    ['POST', `/tarifas/me/ordenes/${ordenId}/pago`, {}],
  ];

  for (const [metodo, ruta, body] of rutas) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.orden, undefined, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.operaciones, undefined, `${metodo} ${ruta}`);
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    for (const [metodo, ruta, body] of [
      ['GET', '/tarifas/me/pagos', undefined],
      ['POST', `/tarifas/me/ordenes/${ordenId}/pago`, {}],
    ]) {
      const respuesta = await peticion(app.baseUrl, ruta, {
        method: metodo, token: actor.token, body,
      });
      assert.equal(respuesta.estado, 403, `${rol} ${metodo} ${ruta}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(respuesta.cuerpo.orden, undefined);
      assert.equal(respuesta.cuerpo.ordenes, undefined);
    }
  }
});

test('un pasajero no accede a órdenes ni viajes ajenos y no puede pagarlos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await viajeAsignado(app);
  await finalizarViaje(app, primero);
  const ordenes = await peticion(app.baseUrl, `/tarifas/viajes/${primero.viaje.id}`, {
    token: primero.cliente.token,
  });
  assert.equal(ordenes.estado, 200, JSON.stringify(ordenes.cuerpo));
  const [orden] = ordenes.cuerpo.ordenes;
  assert.equal(orden.estado, 'pendiente');

  const intruso = await sesionPasajero(app);
  const metodoIntruso = await registrarMetodo(app, intruso.token);

  const viajeAjeno = await peticion(app.baseUrl, `/tarifas/viajes/${primero.viaje.id}`, {
    token: intruso.token,
  });
  assert.equal(viajeAjeno.estado, 403);
  assert.equal(viajeAjeno.cuerpo.error.codigo, 'ORDEN_AJENA');
  assert.equal(viajeAjeno.cuerpo.tarifa, undefined);

  const ordenAjena = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: intruso.token,
  });
  assert.equal(ordenAjena.estado, 403);
  assert.equal(ordenAjena.cuerpo.error.codigo, 'ORDEN_AJENA');
  assert.equal(ordenAjena.cuerpo.operaciones, undefined);

  // Aun con un método propio, el pago de una orden ajena se rechaza y no deja rastro.
  const pagoAjeno = await pagar(app, intruso.token, orden.id, {
    metodoPagoId: metodoIntruso.id,
  });
  assert.equal(pagoAjeno.estado, 403);
  assert.equal(pagoAjeno.cuerpo.error.codigo, 'ORDEN_AJENA');
  assert.equal(pagoAjeno.cuerpo.orden, undefined);
  assert.equal(JSON.stringify(pagoAjeno.cuerpo).includes(orden.id), false);

  const siguePendiente = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: primero.cliente.token,
  });
  assert.equal(siguePendiente.estado, 200);
  assert.equal(siguePendiente.cuerpo.orden.estado, 'pendiente');
  assert.deepEqual(siguePendiente.cuerpo.operaciones, []);

  // El conductor de otro viaje tampoco es parte de esta orden.
  const otroViaje = await viajeAsignado(app);
  const conductorAjeno = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: otroViaje.conductor.token,
  });
  assert.equal(conductorAjeno.estado, 403);
  assert.equal(conductorAjeno.cuerpo.error.codigo, 'ORDEN_AJENA');

  // El historial del intruso sigue vacío: no heredó la orden ajena.
  const historial = await peticion(app.baseUrl, '/tarifas/me/pagos', {
    token: intruso.token,
  });
  assert.equal(historial.estado, 200);
  assert.deepEqual(historial.cuerpo, { ordenes: [], siguienteCursor: null, total: 0 });
});

test('las respuestas de órdenes no filtran tokens, PAN, CVV ni datos internos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await registrarMetodo(app, cliente.token);
  await finalizarViaje(app, { cliente, conductor, viaje });

  const ordenes = await peticion(app.baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: cliente.token,
  });
  assert.equal(ordenes.estado, 200);
  const [orden] = ordenes.cuerpo.ordenes;
  assert.equal(orden.estado, 'capturada');

  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: cliente.token,
  });
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));

  const pago = await peticion(app.baseUrl, `/tarifas/me/ordenes/${orden.id}/pago`, {
    method: 'POST', token: cliente.token, body: {},
  });
  assert.equal(pago.estado, 200, JSON.stringify(pago.cuerpo));

  const historial = await peticion(app.baseUrl, '/tarifas/me/pagos', {
    token: cliente.token,
  });
  const metodos = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: cliente.token,
  });

  const cuerpos = [
    ordenes.cuerpo, detalle.cuerpo, pago.cuerpo, historial.cuerpo, metodos.cuerpo,
  ];
  const serializado = JSON.stringify(cuerpos);
  for (const prohibido of [
    'tok_visa_4242', 'sim-visa-4242', '4111111111111111', 'hashContrasena', 'contrasena',
    'authorization', cliente.email, 'numeroTarjeta',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  // El detalle interno `detalle` de la orden y los metadatos de las operaciones no salen.
  assert.equal(orden.detalle, undefined);
  for (const operacion of detalle.cuerpo.operaciones) {
    assert.deepEqual(
      Object.keys(operacion).sort(),
      ['estado', 'id', 'importe', 'moneda', 'ocurridoEn', 'ordenId', 'referencia', 'tipo'],
    );
    assert.equal(operacion.datos, undefined);
    assert.equal(operacion.actorUsuarioId, undefined);
  }
  // Las referencias publicadas son las de la pasarela simulada, no el token del método.
  assert.ok(
    detalle.cuerpo.operaciones.every(
      (operacion) => /^sim-(aut|cap|rechazo)-/.test(operacion.referencia),
    ),
  );

  // Los medios de pago siguen sin exponer el token ni el dueño.
  assert.equal(metodos.estado, 200);
  for (const metodo of metodos.cuerpo.metodos) {
    assert.equal(metodo.token, undefined);
    assert.equal(metodo.usuarioId, undefined);
    assert.equal(metodo.pan, undefined);
    assert.equal(metodo.cvv, undefined);
    assert.equal(metodo.ultimos4, '4242');
  }
});

test('los identificadores con forma de inyección se rechazan como UUID inválidos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente } = await viajeAsignado(app);
  const valores = [
    '__proto__',
    'constructor',
    'prototype',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.ordenes;--'),
    encodeURIComponent('" OR ""="'),
  ];

  for (const valor of valores) {
    const orden = await peticion(app.baseUrl, `/tarifas/ordenes/${valor}`, {
      token: cliente.token,
    });
    assert.equal(orden.estado, 400, `orden ${valor}`);
    assert.equal(orden.cuerpo.error.codigo, 'DATOS_INVALIDOS', `orden ${valor}`);
    assert.equal(orden.cuerpo.orden, undefined, `orden ${valor}`);

    const viaje = await peticion(app.baseUrl, `/tarifas/viajes/${valor}`, {
      token: cliente.token,
    });
    assert.equal(viaje.estado, 400, `viaje ${valor}`);
    assert.equal(viaje.cuerpo.error.codigo, 'DATOS_INVALIDOS', `viaje ${valor}`);
    assert.equal(viaje.cuerpo.ordenes, undefined, `viaje ${valor}`);

    const pago = await pagar(app, cliente.token, valor, {});
    assert.equal(pago.estado, 400, `pago ${valor}`);
    assert.equal(pago.cuerpo.error.codigo, 'DATOS_INVALIDOS', `pago ${valor}`);
    assert.equal(pago.cuerpo.orden, undefined, `pago ${valor}`);
  }

  // El esquema sigue operativo después de los intentos: nada se ejecutó como SQL.
  const historial = await peticion(app.baseUrl, '/tarifas/me/pagos', {
    token: cliente.token,
  });
  assert.equal(historial.estado, 200);
  assert.equal(historial.cuerpo.total, 0);
});
