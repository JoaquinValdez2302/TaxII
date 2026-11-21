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

test('el listado administrativo de cuentas no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/admin/usuarios');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');
  assert.equal(sinSesion.cuerpo.usuarios, undefined);

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const token = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/admin/usuarios', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.usuarios, undefined);
  }

  const administrador = await sesionConRol(app, 'administrador');
  const permitido = await peticion(app.baseUrl, '/admin/usuarios', {
    token: administrador,
  });
  assert.equal(permitido.estado, 200);
  // El mismo app ya creó un pasajero, un chofer, un operador y el administrador;
  // el listado administrativo debe incluirlos a todos.
  assert.equal(permitido.cuerpo.total, 4);
  assert.equal(permitido.cuerpo.usuarios.length, permitido.cuerpo.total);
  assert.equal(
    permitido.cuerpo.usuarios.some((usuario) => usuario.rol === 'administrador'),
    true,
  );
});

test('el caso de uso también rechaza roles ajenos aunque se invoque fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  await assert.rejects(
    app.casos.listarUsuariosAdministracion({
      actor: { id: 'operador', rol: 'operador' },
    }),
    (error) => error.codigo === 'SOLO_ADMINISTRADOR' && error.estadoHttp === 403,
  );

  await assert.rejects(
    app.casos.listarUsuariosAdministracion({
      actor: { id: 'pasajero', rol: 'pasajero' },
    }),
    (error) => error.codigo === 'SOLO_ADMINISTRADOR' && error.estadoHttp === 403,
  );
});

test('la respuesta no expone hashes, tokens, sesiones ni acepta inyección en buscar', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const emailChofer = `chofer-privacidad-${randomUUID()}@taxii.test`;
  const chofer = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: emailChofer, nombre: 'Chofer Privacidad', rol: 'chofer',
  });
  const loginChofer = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: emailChofer, contrasena: 'Password123!' },
  });
  assert.equal(loginChofer.estado, 200);

  const tokenAdmin = await sesionConRol(app, 'administrador');
  const respuesta = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent('privacidad')}`, { token: tokenAdmin });
  assert.equal(respuesta.estado, 200);
  assert.equal(respuesta.cuerpo.total, 1);

  const [usuario] = respuesta.cuerpo.usuarios;
  assert.equal(usuario.id, chofer.id);
  assert.equal(usuario.email, emailChofer);
  assert.equal(usuario.nombre, 'Chofer Privacidad');
  assert.deepEqual(Object.keys(usuario).sort(), [
    'actualizadoEn', 'creadoEn', 'email', 'estado', 'id', 'nombre', 'rol',
  ]);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'refresh_hash', 'tokens',
    'acceso', 'sesion', 'sid',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  const inyeccion = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent("' OR 1=1 --")}`, {
      token: tokenAdmin,
    });
  assert.equal(inyeccion.estado, 200);
  assert.equal(inyeccion.cuerpo.total, 0);
  assert.deepEqual(inyeccion.cuerpo.usuarios, []);
});

test('las claves de contaminación de prototipo se rechazan en la query', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const tokenAdmin = await sesionConRol(app, 'administrador');

  for (const query of [
    '__proto__[rol]=administrador',
    '__proto__=administrador',
    'constructor[prototype][rol]=administrador',
    'prototype[rol]=administrador',
  ]) {
    const respuesta = await peticion(app.baseUrl, `/admin/usuarios?${query}`, {
      token: tokenAdmin,
    });
    assert.equal(respuesta.estado, 400, query);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', query);
    assert.equal(respuesta.cuerpo.usuarios, undefined);
  }
});

test('el alta de cuentas no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const cuerpo = (sufijo) => ({
    email: `escalada-${sufijo}-${randomUUID()}@taxii.test`,
    nombre: 'Intento de escalada',
    contrasena: 'Password123!',
    rol: 'administrador',
  });

  const sinSesion = cuerpo('anonimo');
  const anonima = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', body: sinSesion,
  });
  assert.equal(anonima.estado, 401);
  assert.equal(anonima.cuerpo.error.codigo, 'TOKEN_REQUERIDO');
  assert.equal(anonima.cuerpo.usuario, undefined);
  assert.equal(
    await app.repositorios.usuarios.buscarPorEmailNormalizado(sinSesion.email),
    null,
    'un alta rechazada no debe dejar la cuenta creada',
  );

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const token = await sesionConRol(app, rol);
    const intento = cuerpo(rol);
    const respuesta = await peticion(app.baseUrl, '/admin/usuarios', {
      method: 'POST', token, body: intento,
    });

    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.usuario, undefined);
    assert.equal(
      await app.repositorios.usuarios.buscarPorEmailNormalizado(intento.email),
      null,
      `el rol ${rol} no debe poder crear un administrador`,
    );
  }
});

/**
 * Esta prueba cuida la frontera que da sentido a `POST /admin/usuarios`: si alguien
 * "arreglara" el registro público para que acepte cualquier rol, cualquiera podría
 * autoproclamarse administrador y el endpoint administrativo dejaría de servir para nada.
 */
test('el registro público sigue sin admitir roles elevados', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  for (const rol of ['operador', 'administrador']) {
    const email = `autoascenso-${rol}-${randomUUID()}@taxii.test`;
    const respuesta = await peticion(app.baseUrl, '/auth/registro', {
      method: 'POST',
      body: { email, nombre: 'Intento de autoascenso', contrasena: 'Password123!', rol },
    });

    assert.equal(respuesta.estado, 400, `rol ${rol}`);
    assert.ok(
      ['DATOS_INVALIDOS', 'ROL_NO_PERMITIDO'].includes(respuesta.cuerpo.error.codigo),
      `rechazo inesperado: ${respuesta.cuerpo.error.codigo}`,
    );
    assert.equal(
      await app.repositorios.usuarios.buscarPorEmailNormalizado(email),
      null,
      `el registro público no debe crear un ${rol}`,
    );
  }
});

test('el alta rechaza contaminación de prototipos y no filtra el hash', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const token = await sesionConRol(app, 'administrador');

  for (const clave of ['__proto__', 'constructor', 'prototype']) {
    const respuesta = await peticion(app.baseUrl, '/admin/usuarios', {
      method: 'POST', token,
      body: {
        email: `proto-${randomUUID()}@taxii.test`,
        nombre: 'Persona de prueba',
        contrasena: 'Password123!',
        rol: 'pasajero',
        [clave]: { esAdministrador: true },
      },
    });

    assert.equal(respuesta.estado, 400, `clave ${clave}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  }

  assert.equal({}.esAdministrador, undefined, 'el objeto global quedó contaminado');

  const alta = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token,
    body: {
      email: `limpia-${randomUUID()}@taxii.test`,
      nombre: 'Persona de prueba',
      contrasena: 'Password123!',
      rol: 'operador',
    },
  });

  assert.equal(alta.estado, 201, JSON.stringify(alta.cuerpo));
  const serializada = JSON.stringify(alta.cuerpo);
  for (const filtracion of ['hashContrasena', 'Password123!', '$2a$', '$2b$']) {
    assert.ok(!serializada.includes(filtracion), `la respuesta filtra ${filtracion}`);
  }
  // El alta devuelve `aPublico()`, no la vista de administración: sin `actualizadoEn`.
  assert.deepEqual(
    Object.keys(alta.cuerpo.usuario).sort(),
    ['creadoEn', 'email', 'estado', 'id', 'nombre', 'rol'],
  );
});
