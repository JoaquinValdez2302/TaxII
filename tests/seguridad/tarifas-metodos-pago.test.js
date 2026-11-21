import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

async function sesion(app, rol = 'pasajero') {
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

function crear(app, token, body) {
  return peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body,
  });
}

function actualizar(app, token, metodoId, body) {
  return peticion(app.baseUrl, `/tarifas/me/metodos-pago/${metodoId}`, {
    method: 'PATCH', token, body,
  });
}

test('los medios de pago no son accesibles sin sesión ni con otro rol', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const metodoId = randomUUID();

  const protegidas = [
    ['GET', '/tarifas/me/metodos-pago', undefined],
    ['POST', '/tarifas/me/metodos-pago', { token: 'tok_visa_4242' }],
    ['PATCH', `/tarifas/me/metodos-pago/${metodoId}`, { alias: 'Personal' }],
    ['DELETE', `/tarifas/me/metodos-pago/${metodoId}`, undefined],
  ];

  for (const [metodo, ruta, body] of protegidas) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.metodo, undefined);
    assert.equal(respuesta.cuerpo.metodos, undefined);
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    for (const [metodo, ruta, body] of protegidas) {
      const respuesta = await peticion(app.baseUrl, ruta, {
        method: metodo, token: actor.token, body,
      });
      assert.equal(respuesta.estado, 403, `${rol} ${metodo} ${ruta}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(respuesta.cuerpo.metodo, undefined);
      assert.equal(respuesta.cuerpo.metodos, undefined);
    }
  }
});

test('un pasajero no accede a los métodos de otro ni por identificador', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const duenio = await sesion(app);
  const intruso = await sesion(app);

  const creada = await crear(app, duenio.token, {
    token: 'tok_visa_4242', alias: 'Personal',
  });
  assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
  const metodo = creada.cuerpo.metodo;

  const listado = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: intruso.token,
  });
  assert.equal(listado.estado, 200);
  assert.deepEqual(listado.cuerpo.metodos, []);

  const ajena = await actualizar(app, intruso.token, metodo.id, { alias: 'Robado' });
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'METODO_PAGO_AJENO');
  assert.equal(ajena.cuerpo.metodo, undefined);
  // El error no repite el alias ni los datos del método ajeno.
  assert.equal(JSON.stringify(ajena.cuerpo).includes('4242'), false);

  const borradoAjeno = await peticion(
    app.baseUrl,
    `/tarifas/me/metodos-pago/${metodo.id}`,
    { method: 'DELETE', token: intruso.token },
  );
  assert.equal(borradoAjeno.estado, 403);
  assert.equal(borradoAjeno.cuerpo.error.codigo, 'METODO_PAGO_AJENO');

  const delDuenio = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: duenio.token,
  });
  assert.equal(delDuenio.cuerpo.metodos.length, 1);
  assert.equal(delDuenio.cuerpo.metodos[0].alias, 'Personal');

  // Un identificador inexistente no revela si pertenece a otro: responde 404.
  const inexistente = await actualizar(app, intruso.token, randomUUID(), { alias: 'Nada' });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'METODO_PAGO_NO_ENCONTRADO');
});

test('no se aceptan PAN, CVV ni vencimiento, y no se filtran en las respuestas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  for (const [nombre, body] of [
    ['PAN', { token: 'tok_visa_4242', pan: '4111111111111111' }],
    ['CVV', { token: 'tok_visa_4242', cvv: '123' }],
    ['vencimiento', { token: 'tok_visa_4242', expiracion: '12/29' }],
    ['titular', { token: 'tok_visa_4242', titular: 'Persona de prueba' }],
    ['número de tarjeta', { token: 'tok_visa_4242', numeroTarjeta: '4111111111111111' }],
  ]) {
    const respuesta = await crear(app, pasajero.token, body);
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.metodo, undefined, nombre);
  }

  const creada = await crear(app, pasajero.token, {
    token: 'tok_visa_4242', alias: 'Personal',
  });
  assert.equal(creada.estado, 201);
  const metodo = creada.cuerpo.metodo;

  const listado = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: pasajero.token,
  });
  const actualizada = await actualizar(app, pasajero.token, metodo.id, { alias: 'Casa' });

  const serializado = JSON.stringify([creada.cuerpo, listado.cuerpo, actualizada.cuerpo]);
  for (const prohibido of [
    'tok_visa_4242', 'token', 'usuarioId', 'pan', 'cvv', 'numeroTarjeta',
    'hashContrasena', 'contrasena', 'authorization', pasajero.email,
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  // La enmascaración conserva únicamente los últimos cuatro dígitos.
  assert.equal(metodo.ultimos4, '4242');
  assert.equal(metodo.marca, 'visa');
  assert.equal(metodo.token, undefined);
  assert.equal(metodo.usuarioId, undefined);
  assert.equal(metodo.pan, undefined);
  assert.equal(metodo.cvv, undefined);
});

test('alias e identificadores con forma de inyección se tratan como datos literales', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  const aliasInyectado = "Alias'; DROP TABLE tarifas.metodos_pago;--";
  assert.ok(aliasInyectado.length <= 50);
  const creada = await crear(app, pasajero.token, {
    token: 'tok_visa_4242', alias: aliasInyectado,
  });
  assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
  assert.equal(creada.cuerpo.metodo.alias, aliasInyectado);

  const listado = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: pasajero.token,
  });
  assert.equal(listado.estado, 200);
  assert.equal(listado.cuerpo.metodos[0].alias, aliasInyectado);

  const actualizada = await actualizar(app, pasajero.token, creada.cuerpo.metodo.id, {
    alias: 'Casa',
  });
  assert.equal(actualizada.estado, 200);
  assert.equal(actualizada.cuerpo.metodo.alias, 'Casa');

  for (const idInvalido of [
    '__proto__',
    'constructor',
    'prototype',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.metodos_pago;--'),
  ]) {
    for (const respuesta of [
      await actualizar(app, pasajero.token, idInvalido, { alias: 'X' }),
      await peticion(app.baseUrl, `/tarifas/me/metodos-pago/${idInvalido}`, {
        method: 'DELETE', token: pasajero.token,
      }),
    ]) {
      assert.equal(respuesta.estado, 400, idInvalido);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
      assert.equal(respuesta.cuerpo.metodo, undefined, idInvalido);
    }
  }
});

test('la contaminación de prototipo no escala privilegios ni crea métodos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  const conProto = JSON.parse(
    '{"token":"tok_visa_4242","__proto__":{"rol":"administrador"}}',
  );
  for (const body of [
    conProto,
    { token: 'tok_visa_4242', constructor: { prototype: { rol: 'administrador' } } },
    { token: 'tok_visa_4242', alias: { toString: () => 'Admin' } },
    { token: 'tok_visa_4242', alias: ['Personal'] },
  ]) {
    const respuesta = await crear(app, pasajero.token, body);
    assert.equal(respuesta.estado, 400, JSON.stringify(body));
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
    assert.equal(respuesta.cuerpo.metodo, undefined);
  }

  const listado = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    token: pasajero.token,
  });
  assert.deepEqual(listado.cuerpo.metodos, []);

  // El token se resuelve con `Object.hasOwn`: un nombre heredado no es un token válido.
  for (const token of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const respuesta = await crear(app, pasajero.token, { token });
    assert.equal(respuesta.estado, 400, token);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', token);
  }
});
