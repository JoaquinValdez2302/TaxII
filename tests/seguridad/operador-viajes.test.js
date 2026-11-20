import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import { sesionAdministrador, sesionOperador, viajeAsignado } from '../ayudas/viajes.js';

async function sesionConRol(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

test('el panel de operación no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/operador/viajes');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'chofer']) {
    const { token } = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/operador/viajes', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.viajes, undefined);
  }

  for (const sesion of [await sesionOperador(app), await sesionAdministrador(app)]) {
    const permitido = await peticion(app.baseUrl, '/operador/viajes', { token: sesion.token });
    assert.equal(permitido.estado, 200);
    assert.deepEqual(permitido.cuerpo, { viajes: [], siguienteCursor: null, total: 0 });
  }
});

test('el caso de uso de viajes también rechaza roles ajenos fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  for (const rol of ['pasajero', 'chofer']) {
    await assert.rejects(
      app.casosViajes.listarViajesOperacion({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }
});

test('el listado de operación no expone hashes, códigos ni datos personales', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const administrador = await sesionAdministrador(app);
  const operador = await sesionOperador(app);
  const { viaje, cliente } = await viajeAsignado(app, { admin: administrador });

  // Emitir el código deja un hash en la base: el listado no debe arrastrarlo.
  const emision = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  assert.equal(emision.estado, 201, JSON.stringify(emision.cuerpo));

  const respuesta = await peticion(app.baseUrl, '/operador/viajes?estado=todos', {
    token: operador.token,
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 1);

  const [item] = respuesta.cuerpo.viajes;
  assert.equal(item.id, viaje.id);
  assert.equal(item.codigoEmitido, true);
  assert.equal('codigoHash' in item, false);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'codigoHash', 'codigo_hash', 'hashContrasena', 'contrasena', 'refresh',
    'access', '@test.local', '@taxii.test', 'Persona de prueba', '+54 11',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('el panel rechaza campos desconocidos y contaminación de prototipo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  for (const consulta of [
    '?desconocido=1',
    '?__proto__=administrador',
    '?__proto__[rol]=administrador',
    '?constructor[prototype][rol]=administrador',
  ]) {
    const respuesta = await peticion(app.baseUrl, `/operador/viajes${consulta}`, {
      token: operador.token,
    });
    assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.viajes, undefined, `consulta ${consulta}`);
  }

  // La contaminación no debe alterar el prototipo global.
  assert.equal({}.rol, undefined);
});
