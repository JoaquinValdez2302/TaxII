import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, viajeAsignado,
} from '../ayudas/viajes.js';

const CUERPO_VALIDO = { importe: 1, motivo: 'Reintegro de prueba seguro.' };

async function registrarMetodo(app, token) {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: { token: 'tok_visa_4242' },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
}

async function viajeCapturado(app) {
  const datos = await viajeAsignado(app);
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
  return { ...datos, orden: ordenes.cuerpo.ordenes[0] };
}

function listar(app, token, consulta = '') {
  return peticion(app.baseUrl, `/admin/tarifas/ordenes${consulta}`, { token });
}

function reintegrar(app, token, ordenId, body = CUERPO_VALIDO, headers = {}) {
  return peticion(app.baseUrl, `/admin/tarifas/ordenes/${ordenId}/reintegros`, {
    method: 'POST', token, body, headers,
  });
}

test('el historial y el reintegro administrativos exigen sesión', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const ordenId = randomUUID();
  for (const [metodo, ruta, body] of [
    ['GET', '/admin/tarifas/ordenes', undefined],
    ['POST', `/admin/tarifas/ordenes/${ordenId}/reintegros`, CUERPO_VALIDO],
  ]) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.orden, undefined, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.ordenes, undefined, `${metodo} ${ruta}`);
  }
});

test('pasajero y chofer no acceden al historial ni pueden reintegrar', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, orden } = await viajeCapturado(app);
  assert.equal(orden.estado, 'capturada');

  for (const [actor, nombre] of [[cliente, 'pasajero'], [conductor, 'chofer']]) {
    const listado = await listar(app, actor.token);
    assert.equal(listado.estado, 403, nombre);
    assert.equal(listado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(listado.cuerpo.ordenes, undefined, nombre);
    assert.equal(listado.cuerpo.total, undefined, nombre);

    const reintegro = await reintegrar(app, actor.token, orden.id);
    assert.equal(reintegro.estado, 403, nombre);
    assert.equal(reintegro.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(reintegro.cuerpo.orden, undefined, nombre);
    assert.equal(reintegro.cuerpo.operacion, undefined, nombre);
  }

  // Aun siendo el dueño de la orden, el pasajero no puede reintegrarla: el rol se exige
  // antes de mirar el recurso y la orden sigue intacta.
  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: cliente.token,
  });
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.orden.estado, 'capturada');
  assert.equal(detalle.cuerpo.orden.reintegrado, 0);
  assert.deepEqual(
    detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura'],
  );
});

test('las respuestas administrativas no filtran tokens, PAN ni datos internos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  const administrador = await sesionAdministrador(app);

  const listado = await listar(app, operador.token);
  assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
  assert.equal(listado.cuerpo.total, 1);
  assert.equal(listado.cuerpo.ordenes[0].id, orden.id);
  assert.equal(listado.cuerpo.ordenes[0].detalle, undefined);

  const reintegro = await reintegrar(app, administrador.token, orden.id, {
    importe: 2,
    motivo: 'Reintegro auditado por administración.',
  });
  assert.equal(reintegro.estado, 201, JSON.stringify(reintegro.cuerpo));
  assert.equal(reintegro.cuerpo.operacion.datos, undefined);
  assert.equal(reintegro.cuerpo.operacion.actorUsuarioId, undefined);

  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: administrador.token,
  });
  assert.equal(detalle.estado, 200);

  const serializado = JSON.stringify([listado.cuerpo, reintegro.cuerpo, detalle.cuerpo]);
  for (const prohibido of [
    'tok_visa_4242', 'sim-visa-4242', '4111111111111111', 'pan', 'cvv',
    'hashContrasena', 'contrasena', 'authorization', cliente.email,
    'actorUsuarioId', '"detalle"',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('los identificadores con forma de inyección se rechazan sin tocar las órdenes',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    await viajeCapturado(app);
    const operador = await sesionOperador(app);

    for (const valor of [
      '__proto__',
      'constructor',
      'prototype',
      encodeURIComponent("' OR 1=1 --"),
      encodeURIComponent('1;DROP TABLE tarifas.ordenes;--'),
      encodeURIComponent('" OR ""="'),
    ]) {
      const reintegro = await reintegrar(app, operador.token, valor);
      assert.equal(reintegro.estado, 400, `reintegro ${valor}`);
      assert.equal(reintegro.cuerpo.error.codigo, 'DATOS_INVALIDOS', `reintegro ${valor}`);
      assert.equal(reintegro.cuerpo.orden, undefined, `reintegro ${valor}`);

      const listado = await listar(
        app,
        operador.token,
        `?usuarioId=${valor}`,
      );
      assert.equal(listado.estado, 400, `listado ${valor}`);
      assert.equal(listado.cuerpo.error.codigo, 'DATOS_INVALIDOS', `listado ${valor}`);
      assert.equal(listado.cuerpo.ordenes, undefined, `listado ${valor}`);
    }

    // El esquema sigue operativo y la orden no cambió.
    const listado = await listar(app, operador.token);
    assert.equal(listado.estado, 200);
    assert.equal(listado.cuerpo.total, 1);
    assert.equal(listado.cuerpo.ordenes[0].estado, 'capturada');
    assert.equal(listado.cuerpo.ordenes[0].reintegrado, 0);
  });

test('el cuerpo del reintegro rechaza campos desconocidos y claves de prototipo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);

  const contaminado = JSON.parse(
    `{"importe":1,"motivo":"Reintegro de prueba seguro.","__proto__":{"rol":"administrador"}}`,
  );
  for (const [nombre, body] of [
    ['actor', { ...CUERPO_VALIDO, actorUsuarioId: randomUUID() }],
    ['orden', { ...CUERPO_VALIDO, ordenId: randomUUID() }],
    ['usuario', { ...CUERPO_VALIDO, usuarioId: randomUUID() }],
    ['PAN', { ...CUERPO_VALIDO, pan: '4111111111111111' }],
    ['CVV', { ...CUERPO_VALIDO, cvv: '123' }],
    ['token', { ...CUERPO_VALIDO, token: 'tok_visa_4242' }],
    ['__proto__', contaminado],
    ['constructor.prototype', {
      ...CUERPO_VALIDO,
      constructor: { prototype: { rol: 'administrador' } },
    }],
  ]) {
    const respuesta = await reintegrar(app, operador.token, orden.id, body);
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
  }

  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: operador.token,
  });
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.orden.estado, 'capturada');
  assert.equal(detalle.cuerpo.orden.reintegrado, 0);
});

test('un usuario bloqueado no puede listar ni reintegrar', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);

  const bloqueo = await peticion(app.baseUrl, `/auth/usuarios/${operador.usuario.id}/estado`, {
    method: 'PATCH',
    token: (await sesionAdministrador(app)).token,
    body: { estado: 'bloqueado' },
  });
  assert.equal(bloqueo.estado, 200, JSON.stringify(bloqueo.cuerpo));

  const listado = await listar(app, operador.token);
  assert.equal(listado.estado, 401);
  assert.equal(listado.cuerpo.ordenes, undefined);

  const reintegro = await reintegrar(app, operador.token, orden.id);
  assert.equal(reintegro.estado, 401);
  assert.equal(reintegro.cuerpo.orden, undefined);
});
