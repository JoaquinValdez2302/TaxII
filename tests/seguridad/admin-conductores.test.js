import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

async function sesionConRol(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return login.cuerpo.tokens.acceso;
}

test('la cola administrativa no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/admin/conductores');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const token = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/admin/conductores', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.conductores, undefined);
  }

  const administrador = await sesionConRol(app, 'administrador');
  const permitido = await peticion(app.baseUrl, '/admin/conductores', {
    token: administrador,
  });
  assert.equal(permitido.estado, 200);
  assert.deepEqual(permitido.cuerpo, { conductores: [], siguienteCursor: null, total: 0 });
});

test('el caso de uso también rechaza roles ajenos aunque se invoque fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  await assert.rejects(
    app.casosConductores.listarConductoresAdministracion({
      actor: { id: 'operador', rol: 'operador' },
    }),
    (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
  );
});

test('la respuesta no expone secretos ni datos internos de documentos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const emailChofer = `chofer-privacidad-${randomUUID()}@taxii.test`;
  const chofer = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: emailChofer, nombre: 'Chofer Privacidad', rol: 'chofer',
  });
  const loginChofer = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: emailChofer, contrasena: 'Password123!' },
  });
  await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT',
    token: loginChofer.cuerpo.tokens.acceso,
    body: { telefono: '+54 11 1234-5678' },
  });
  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT',
    token: loginChofer.cuerpo.tokens.acceso,
    body: { referencia: 'ruta-interna-del-archivo', venceEn: '2090-12-31' },
  });

  const tokenAdmin = await sesionConRol(app, 'administrador');
  const respuesta = await peticion(app.baseUrl, '/admin/conductores', { token: tokenAdmin });
  assert.equal(respuesta.estado, 200);
  assert.equal(respuesta.cuerpo.conductores.length, 1);

  const [conductor] = respuesta.cuerpo.conductores;
  assert.equal(conductor.usuarioId, chofer.id);
  assert.equal(conductor.nombre, 'Chofer Privacidad');
  assert.equal(conductor.email, emailChofer);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'token', 'referencia',
    'documentos', 'latitud', 'longitud',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
