import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

const CAMPOS_METODO = [
  'actualizadoEn', 'alias', 'creadoEn', 'estado', 'id', 'marca', 'predeterminado', 'tipo',
  'ultimos4',
];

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

async function crearMetodo(app, token, datos = { token: 'tok_visa_4242', alias: 'Personal' }) {
  return peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: datos,
  });
}

function listar(app, token) {
  return peticion(app.baseUrl, '/tarifas/me/metodos-pago', { token });
}

function actualizar(app, token, metodoId, body) {
  return peticion(app.baseUrl, `/tarifas/me/metodos-pago/${metodoId}`, {
    method: 'PATCH', token, body,
  });
}

function eliminar(app, token, metodoId) {
  return peticion(app.baseUrl, `/tarifas/me/metodos-pago/${metodoId}`, {
    method: 'DELETE', token,
  });
}

test('POST y GET /tarifas/me/metodos-pago crean y listan sólo los activos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  const creada = await crearMetodo(app, pasajero.token);
  assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
  const metodo = creada.cuerpo.metodo;
  assert.deepEqual(Object.keys(metodo).sort(), CAMPOS_METODO);
  assert.match(metodo.id, /^[0-9a-f-]{36}$/);
  assert.equal(metodo.tipo, 'tarjeta_simulada');
  assert.equal(metodo.marca, 'visa');
  assert.equal(metodo.ultimos4, '4242');
  assert.equal(metodo.alias, 'Personal');
  assert.equal(metodo.predeterminado, true, 'el primero activo es predeterminado');
  assert.equal(metodo.estado, 'activo');
  assert.equal(metodo.usuarioId, undefined);
  assert.equal(metodo.token, undefined);

  const almacenada = await app.repositorios.metodosPago.buscarPorId(metodo.id);
  assert.ok(almacenada);
  assert.equal(almacenada.usuarioId, pasajero.usuario.id);
  assert.equal(almacenada.token, 'sim-visa-4242', 'se guarda la referencia tokenizada');

  const segunda = await crearMetodo(app, pasajero.token, {
    token: 'tok_mastercard_5555', alias: 'Trabajo',
  });
  assert.equal(segunda.estado, 201, JSON.stringify(segunda.cuerpo));
  assert.equal(segunda.cuerpo.metodo.predeterminado, false);

  const listado = await listar(app, pasajero.token);
  assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
  assert.equal(listado.cuerpo.metodos.length, 2);
  assert.equal(listado.cuerpo.metodos.filter((item) => item.predeterminado).length, 1);
  for (const item of listado.cuerpo.metodos) {
    assert.deepEqual(Object.keys(item).sort(), CAMPOS_METODO);
    assert.equal(item.usuarioId, undefined);
    assert.equal(item.token, undefined);
  }
  assert.equal(
    listado.cuerpo.metodos.some((item) => item.id === metodo.id),
    true,
  );
});

test('PATCH cambia el alias y mueve el predeterminado sin dejar dos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  const primera = (await crearMetodo(app, pasajero.token)).cuerpo.metodo;
  const segunda = (await crearMetodo(app, pasajero.token, {
    token: 'tok_mastercard_5555',
  })).cuerpo.metodo;

  const alias = await actualizar(app, pasajero.token, segunda.id, { alias: '  Trabajo  ' });
  assert.equal(alias.estado, 200, JSON.stringify(alias.cuerpo));
  assert.equal(alias.cuerpo.metodo.alias, 'Trabajo');
  assert.equal(alias.cuerpo.metodo.id, segunda.id);

  const predeterminado = await actualizar(app, pasajero.token, segunda.id, {
    predeterminado: true,
  });
  assert.equal(predeterminado.estado, 200, JSON.stringify(predeterminado.cuerpo));
  assert.equal(predeterminado.cuerpo.metodo.predeterminado, true);

  const listado = await listar(app, pasajero.token);
  const porId = new Map(listado.cuerpo.metodos.map((item) => [item.id, item]));
  assert.equal(porId.get(primera.id).predeterminado, false);
  assert.equal(porId.get(segunda.id).predeterminado, true);

  // Desmarcar el predeterminado actual es válido y deja al pasajero sin predeterminado.
  const sinDefault = await actualizar(app, pasajero.token, segunda.id, {
    predeterminado: false,
  });
  assert.equal(sinDefault.estado, 200, JSON.stringify(sinDefault.cuerpo));
  const despues = await listar(app, pasajero.token);
  assert.equal(despues.cuerpo.metodos.some((item) => item.predeterminado), false);
});

test('DELETE hace borrado lógico y el método deja de listarse', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);
  const metodo = (await crearMetodo(app, pasajero.token)).cuerpo.metodo;

  const borrado = await eliminar(app, pasajero.token, metodo.id);
  assert.equal(borrado.estado, 204, JSON.stringify(borrado.cuerpo));
  assert.equal(borrado.cuerpo, null);

  const listado = await listar(app, pasajero.token);
  assert.deepEqual(listado.cuerpo.metodos, []);

  const almacenado = await app.repositorios.metodosPago.buscarPorId(metodo.id);
  assert.ok(almacenado, 'la fila se conserva para referencias históricas');
  assert.equal(almacenado.estado, 'eliminado');
  assert.equal(almacenado.predeterminado, false);

  for (const respuesta of [
    await actualizar(app, pasajero.token, metodo.id, { alias: 'Tarde' }),
    await eliminar(app, pasajero.token, metodo.id),
  ]) {
    assert.equal(respuesta.estado, 404, JSON.stringify(respuesta.cuerpo));
    assert.equal(respuesta.cuerpo.error.codigo, 'METODO_PAGO_NO_ENCONTRADO');
  }
});

test('las rutas exigen sesión y el rol pasajero', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const metodoId = randomUUID();
  const cuerpo = { token: 'tok_visa_4242' };

  const protegidas = [
    ['GET', '/tarifas/me/metodos-pago', undefined],
    ['POST', '/tarifas/me/metodos-pago', cuerpo],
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
    }
  }
});

test('un pasajero no puede ver ni tocar los métodos de otro', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const duenio = await sesion(app);
  const otro = await sesion(app);
  const metodo = (await crearMetodo(app, duenio.token)).cuerpo.metodo;

  assert.deepEqual((await listar(app, otro.token)).cuerpo.metodos, []);

  for (const respuesta of [
    await actualizar(app, otro.token, metodo.id, { alias: 'Ajeno' }),
    await actualizar(app, otro.token, metodo.id, { predeterminado: true }),
    await eliminar(app, otro.token, metodo.id),
  ]) {
    assert.equal(respuesta.estado, 403, JSON.stringify(respuesta.cuerpo));
    assert.equal(respuesta.cuerpo.error.codigo, 'METODO_PAGO_AJENO');
    assert.equal(respuesta.cuerpo.metodo, undefined);
  }

  const propio = await listar(app, duenio.token);
  assert.equal(propio.cuerpo.metodos.length, 1);
  assert.equal(propio.cuerpo.metodos[0].alias, 'Personal');

  const inexistente = await actualizar(app, duenio.token, randomUUID(), { alias: 'Nada' });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'METODO_PAGO_NO_ENCONTRADO');
});

test('el alta y la actualización rechazan campos desconocidos, PAN y CVV', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);
  const metodo = (await crearMetodo(app, pasajero.token)).cuerpo.metodo;

  const altasInvalidas = [
    ['PAN', { token: 'tok_visa_4242', pan: '4111111111111111' }],
    ['CVV', { token: 'tok_visa_4242', cvv: '123' }],
    ['vencimiento', { token: 'tok_visa_4242', vencimiento: '12/29' }],
    ['titular', { token: 'tok_visa_4242', titular: 'Persona' }],
    ['campo desconocido', { token: 'tok_visa_4242', predeterminado: true }],
    ['token con mayúsculas', { token: 'TOK_VISA_4242' }],
    ['token corto', { token: 'tok_' }],
    ['token sin prefijo', { token: 'visa_4242' }],
    ['token nulo', { token: null }],
  ];
  for (const [nombre, body] of altasInvalidas) {
    const respuesta = await crearMetodo(app, pasajero.token, body);
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.metodo, undefined, nombre);
  }

  const tokenDesconocido = await crearMetodo(app, pasajero.token, {
    token: 'tok_desconocido_9999',
  });
  assert.equal(tokenDesconocido.estado, 400);
  assert.equal(tokenDesconocido.cuerpo.error.codigo, 'METODO_PAGO_INVALIDO');

  const actualizacionesInvalidas = [
    ['vacía', {}],
    ['PAN', { pan: '4111111111111111' }],
    ['CVV', { cvv: '123' }],
    ['alias nulo', { alias: null }],
    ['alias largo', { alias: 'x'.repeat(51) }],
    ['predeterminado no booleano', { predeterminado: 'si' }],
    ['campo desconocido', { token: 'tok_visa_4242' }],
  ];
  for (const [nombre, body] of actualizacionesInvalidas) {
    const respuesta = await actualizar(app, pasajero.token, metodo.id, body);
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
  }

  // Claves de contaminación de prototipo: no son propiedades propias del esquema estricto.
  for (const body of [
    JSON.parse('{"token":"tok_visa_4242","__proto__":{"rol":"administrador"}}'),
    { token: 'tok_visa_4242', constructor: { prototype: { rol: 'administrador' } } },
  ]) {
    const respuesta = await crearMetodo(app, pasajero.token, body);
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  }
  const patchContaminado = JSON.parse('{"__proto__":{"predeterminado":true}}');
  const respuestaPatch = await actualizar(
    app, pasajero.token, metodo.id, patchContaminado,
  );
  assert.equal(respuestaPatch.estado, 400);
  assert.equal(respuestaPatch.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});

test('el identificador del método se valida como UUID', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  for (const idInvalido of [
    'abc',
    '__proto__',
    'constructor',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.metodos_pago;--'),
  ]) {
    for (const respuesta of [
      await actualizar(app, pasajero.token, idInvalido, { alias: 'X' }),
      await eliminar(app, pasajero.token, idInvalido),
    ]) {
      assert.equal(respuesta.estado, 400, idInvalido);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
      assert.equal(respuesta.cuerpo.metodo, undefined, idInvalido);
    }
  }
});

test('la Idempotency-Key evita duplicar el alta y se acota al pasajero', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);
  const otro = await sesion(app);
  const clave = `metodo-${randomUUID()}`;
  const body = { token: 'tok_visa_4242', alias: 'Personal' };

  const primera = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token, body,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
  assert.equal(primera.encabezados.get('idempotent-replayed'), null);

  const repetida = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token, body,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(repetida.estado, 201);
  assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetida.cuerpo, primera.cuerpo);

  const listado = await listar(app, pasajero.token);
  assert.equal(listado.cuerpo.metodos.length, 1);

  const otroCuerpo = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token,
    body: { token: 'tok_mastercard_5555' },
    headers: { 'idempotency-key': clave },
  });
  assert.equal(otroCuerpo.estado, 409);
  assert.equal(otroCuerpo.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_REUTILIZADA');

  const claveInvalida = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: pasajero.token, body,
    headers: { 'idempotency-key': 'clave con espacios' },
  });
  assert.equal(claveInvalida.estado, 400);
  assert.equal(claveInvalida.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_INVALIDA');

  // El alcance incluye al actor: la misma clave de otro pasajero crea su propio método.
  const deOtro = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: otro.token, body,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(deOtro.estado, 201, JSON.stringify(deOtro.cuerpo));
  assert.notEqual(deOtro.cuerpo.metodo.id, primera.cuerpo.metodo.id);
  assert.equal(deOtro.cuerpo.metodo.predeterminado, true);
});

test('las respuestas no exponen token, PAN, dueño ni datos de la sesión', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await sesion(app);

  const creada = await crearMetodo(app, pasajero.token);
  const listado = await listar(app, pasajero.token);
  const actualizada = await actualizar(app, pasajero.token, creada.cuerpo.metodo.id, {
    alias: 'Casa',
  });
  const borrada = await eliminar(app, pasajero.token, creada.cuerpo.metodo.id);

  const serializado = JSON.stringify([
    creada.cuerpo, listado.cuerpo, actualizada.cuerpo, borrada.cuerpo,
  ]);
  for (const prohibido of [
    'tok_visa_4242', 'token', 'usuarioId', 'pan', 'cvv', 'hashContrasena',
    'contrasena', 'authorization', 'refresh', 'tokens', pasajero.email,
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  const metodo = creada.cuerpo.metodo;
  assert.equal(metodo.ultimos4, '4242');
  assert.equal(metodo.marca, 'visa');
  assert.equal(metodo.token, undefined);
  assert.equal(metodo.usuarioId, undefined);
});
