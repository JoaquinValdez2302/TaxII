import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import { ROLES_VALIDOS } from '../../src/dominio/identidad/Usuario.js';

const CAMPOS_ADMINISTRACION = [
  'actualizadoEn', 'creadoEn', 'email', 'estado', 'id', 'nombre', 'rol',
];

async function iniciarSesion(app, {
  email = `${randomUUID()}@taxii.test`, nombre = 'Persona de prueba',
  rol = 'pasajero', estado = 'activo', creadoEn, actualizadoEn,
} = {}) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre, rol,
  });
  if (estado !== 'activo') {
    await app.repositorios.usuarios.actualizarEstado(usuario.id, estado, new Date());
  }
  if (creadoEn) {
    usuario.creadoEn = creadoEn;
    usuario.actualizadoEn = actualizadoEn ?? creadoEn;
  }
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

function marca() {
  return `usuarios-admin-${randomUUID().slice(0, 8)}`;
}

test('GET /admin/usuarios lista con orden, filtros, paginación y vista de administración', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const prefijo = marca();

  const admin = await iniciarSesion(app, {
    email: `${prefijo}-admin@taxii.test`, nombre: 'Administradora',
    rol: 'administrador', creadoEn: new Date('2025-01-01T10:00:00.000Z'),
  });
  const pasajero = await iniciarSesion(app, {
    email: `${prefijo}-pasajero@taxii.test`, nombre: 'Pasajero Uno',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
  });
  const chofer = await iniciarSesion(app, {
    email: `${prefijo}-chofer@taxii.test`, nombre: 'Chofer Uno', rol: 'chofer',
    creadoEn: new Date('2026-01-02T10:00:00.000Z'),
  });
  const operador = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `${prefijo}-operador@taxii.test`, nombre: 'Operador Uno', rol: 'operador',
  });
  await app.repositorios.usuarios.actualizarEstado(operador.id, 'bloqueado', new Date());
  operador.creadoEn = new Date('2026-01-03T10:00:00.000Z');
  operador.actualizadoEn = new Date('2026-01-03T10:00:00.000Z');

  const respuesta = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}`, { token: admin.token });

  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 4);
  assert.equal(respuesta.cuerpo.siguienteCursor, null);
  assert.deepEqual(
    respuesta.cuerpo.usuarios.map((usuario) => usuario.id),
    [operador.id, chofer.usuario.id, pasajero.usuario.id, admin.usuario.id],
  );

  const [primero] = respuesta.cuerpo.usuarios;
  assert.deepEqual(Object.keys(primero).sort(), CAMPOS_ADMINISTRACION);
  assert.equal(primero.email, `${prefijo}-operador@taxii.test`);
  assert.equal(primero.nombre, 'Operador Uno');
  assert.equal(primero.rol, 'operador');
  assert.equal(primero.estado, 'bloqueado');
  assert.equal(primero.creadoEn, '2026-01-03T10:00:00.000Z');
  assert.equal(primero.actualizadoEn, '2026-01-03T10:00:00.000Z');

  assert.equal(respuesta.cuerpo.usuarios[1].rol, 'chofer');
  assert.equal(respuesta.cuerpo.usuarios[2].rol, 'pasajero');
  assert.equal(respuesta.cuerpo.usuarios[3].rol, 'administrador');

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'token', 'refresh', 'sesion',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  const soloChofer = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&rol=chofer`, {
      token: admin.token,
    });
  assert.equal(soloChofer.estado, 200);
  assert.equal(soloChofer.cuerpo.total, 1);
  assert.equal(soloChofer.cuerpo.usuarios[0].id, chofer.usuario.id);

  const bloqueados = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&estado=bloqueado`, {
      token: admin.token,
    });
  assert.equal(bloqueados.estado, 200);
  assert.equal(bloqueados.cuerpo.total, 1);
  assert.equal(bloqueados.cuerpo.usuarios[0].id, operador.id);

  const combinados = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&rol=pasajero&estado=bloqueado`, {
      token: admin.token,
    });
  assert.equal(combinados.estado, 200);
  assert.equal(combinados.cuerpo.total, 0);
  assert.deepEqual(combinados.cuerpo.usuarios, []);

  const primeraPagina = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&limite=2`, {
      token: admin.token,
    });
  assert.equal(primeraPagina.estado, 200);
  assert.equal(primeraPagina.cuerpo.usuarios.length, 2);
  assert.equal(primeraPagina.cuerpo.total, 4);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '2');

  const segundaPagina = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&limite=2&cursor=${primeraPagina.cuerpo.siguienteCursor}`, {
      token: admin.token,
    });
  assert.equal(segundaPagina.estado, 200);
  assert.deepEqual(
    segundaPagina.cuerpo.usuarios.map((usuario) => usuario.id),
    [pasajero.usuario.id, admin.usuario.id],
  );
  assert.equal(segundaPagina.cuerpo.total, 4);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);

  const fueraDeRango = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&limite=2&cursor=99`, {
      token: admin.token,
    });
  assert.equal(fueraDeRango.estado, 200);
  assert.deepEqual(fueraDeRango.cuerpo.usuarios, []);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);
  assert.equal(fueraDeRango.cuerpo.total, 4);
});

test('la búsqueda ignora mayúsculas y trata % y _ como literales', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const prefijo = marca();

  const admin = await iniciarSesion(app, {
    email: `${prefijo}-admin@taxii.test`, rol: 'administrador',
  });
  await iniciarSesion(app, {
    email: `${prefijo}-normal@taxii.test`, nombre: 'Búsqueda Normal',
  });
  await iniciarSesion(app, {
    email: `${prefijo}-porcentaje%literal@taxii.test`, nombre: 'Cien%Literal',
  });
  await iniciarSesion(app, {
    email: `${prefijo}-guion_bajo@taxii.test`, nombre: 'Guion_Bajo',
  });

  const sinMayusculas = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent('BÚSQUEDA NORMAL')}`, {
      token: admin.token,
    });
  assert.equal(sinMayusculas.estado, 200);
  assert.equal(sinMayusculas.cuerpo.total, 1);
  assert.equal(sinMayusculas.cuerpo.usuarios[0].nombre, 'Búsqueda Normal');

  const porcentaje = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent('%')}`, { token: admin.token });
  assert.equal(porcentaje.estado, 200);
  assert.equal(porcentaje.cuerpo.total, 1);
  assert.equal(porcentaje.cuerpo.usuarios[0].nombre, 'Cien%Literal');

  const guionBajo = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent('_')}`, { token: admin.token });
  assert.equal(guionBajo.estado, 200);
  assert.equal(guionBajo.cuerpo.total, 1);
  assert.equal(guionBajo.cuerpo.usuarios[0].nombre, 'Guion_Bajo');

  const vacia = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent('   ')}`, { token: admin.token });
  assert.equal(vacia.estado, 200);
  assert.equal(vacia.cuerpo.total, 4);
});

test('GET /admin/usuarios exige administrador y valida la query', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const prefijo = marca();

  const admin = await iniciarSesion(app, {
    email: `${prefijo}-admin@taxii.test`, rol: 'administrador',
  });

  const sinToken = await peticion(app.baseUrl, '/admin/usuarios');
  assert.equal(sinToken.estado, 401);
  assert.equal(sinToken.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const sesion = await iniciarSesion(app, {
      email: `${prefijo}-${rol}@taxii.test`, rol,
    });
    const denegado = await peticion(app.baseUrl, '/admin/usuarios', {
      token: sesion.token,
    });
    assert.equal(denegado.estado, 403, `rol ${rol}`);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(denegado.cuerpo.usuarios, undefined);
  }

  const sinResultados = await peticion(app.baseUrl,
    `/admin/usuarios?buscar=${encodeURIComponent(prefijo)}&rol=pasajero&estado=bloqueado`, {
      token: admin.token,
    });
  assert.equal(sinResultados.estado, 200);
  assert.deepEqual(sinResultados.cuerpo, {
    usuarios: [], siguienteCursor: null, total: 0,
  });

  for (const cursor of ['abc', '-1', '', '1.5', '999999999999999999999']) {
    const respuesta = await peticion(app.baseUrl,
      `/admin/usuarios?cursor=${encodeURIComponent(cursor)}`, { token: admin.token });
    assert.equal(respuesta.estado, 400, `cursor ${JSON.stringify(cursor)}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'CURSOR_INVALIDO');
  }

  for (const limite of ['0', '101', '-1']) {
    const respuesta = await peticion(app.baseUrl, `/admin/usuarios?limite=${limite}`, {
      token: admin.token,
    });
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.cuerpo.error.codigo, 'LIMITE_INVALIDO');
  }

  const limiteNoNumerico = await peticion(app.baseUrl, '/admin/usuarios?limite=abc', {
    token: admin.token,
  });
  assert.equal(limiteNoNumerico.estado, 400);
  assert.equal(limiteNoNumerico.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  for (const query of ['rol=superadmin', 'estado=inactivo']) {
    const respuesta = await peticion(app.baseUrl, `/admin/usuarios?${query}`, {
      token: admin.token,
    });
    assert.equal(respuesta.estado, 400, query);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  }

  const campoDesconocido = await peticion(app.baseUrl, '/admin/usuarios?orden=desc', {
    token: admin.token,
  });
  assert.equal(campoDesconocido.estado, 400);
  assert.equal(campoDesconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const valido = await peticion(app.baseUrl,
    '/admin/usuarios?rol=administrador&estado=activo&limite=1&cursor=0', {
      token: admin.token,
    });
  assert.equal(valido.estado, 200);
  assert.equal(valido.cuerpo.siguienteCursor, null);
  assert.equal(valido.cuerpo.usuarios.length, 1);
  assert.equal(valido.cuerpo.usuarios[0].id, admin.usuario.id);
  assert.equal(valido.cuerpo.total, 1);
});

test('POST /admin/usuarios crea cuentas de los cuatro roles y quedan utilizables', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { token } = await iniciarSesion(app, { rol: 'administrador' });
  const prefijo = marca();

  for (const rol of ROLES_VALIDOS) {
    const email = `${prefijo}-${rol}@taxii.test`;
    const alta = await peticion(app.baseUrl, '/admin/usuarios', {
      method: 'POST',
      token,
      body: { email, nombre: `Persona ${rol}`, contrasena: 'Password123!', rol },
    });

    assert.equal(alta.estado, 201, JSON.stringify(alta.cuerpo));
    assert.equal(alta.cuerpo.usuario.rol, rol);
    assert.equal(alta.cuerpo.usuario.estado, 'activo');
    assert.equal(alta.cuerpo.usuario.hashContrasena, undefined);

    // Lo que importa no es que responda 201, sino que la cuenta sirva para entrar.
    const login = await peticion(app.baseUrl, '/auth/login', {
      method: 'POST', body: { email, contrasena: 'Password123!' },
    });
    assert.equal(login.estado, 200, `el ${rol} creado debería poder entrar`);
    assert.equal(login.cuerpo.usuario.rol, rol);
  }
});

test('POST /admin/usuarios valida el cuerpo, el rol y el email repetido', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { token } = await iniciarSesion(app, { rol: 'administrador' });
  const email = `${marca()}@taxii.test`;
  const base = { email, nombre: 'Persona de prueba', contrasena: 'Password123!', rol: 'operador' };

  const primera = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token, body: base,
  });
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));

  const repetida = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token, body: { ...base, nombre: 'Otra persona' },
  });
  assert.equal(repetida.estado, 409);
  assert.equal(repetida.cuerpo.error.codigo, 'EMAIL_YA_REGISTRADO');

  const rolInvalido = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token,
    body: { ...base, email: `otro-${email}`, rol: 'superadministrador' },
  });
  assert.equal(rolInvalido.estado, 400);
  assert.equal(rolInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const campoDesconocido = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token,
    body: { ...base, email: `tercero-${email}`, estado: 'bloqueado' },
  });
  assert.equal(campoDesconocido.estado, 400, 'strictObject debe rechazar campos no declarados');
  assert.equal(campoDesconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});

test('POST /admin/usuarios no duplica la cuenta con la misma Idempotency-Key', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { token } = await iniciarSesion(app, { rol: 'administrador' });
  const email = `${marca()}@taxii.test`;
  const cuerpo = { email, nombre: 'Persona de prueba', contrasena: 'Password123!', rol: 'chofer' };
  const clave = `alta-${randomUUID()}`;

  const primera = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token, body: cuerpo, headers: { 'idempotency-key': clave },
  });
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));

  const reintento = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token, body: cuerpo, headers: { 'idempotency-key': clave },
  });
  assert.equal(reintento.estado, 201, 'el reintento devuelve la respuesta guardada');
  assert.equal(reintento.cuerpo.usuario.id, primera.cuerpo.usuario.id, 'no se creó un segundo usuario');

  // Sin la clave, el mismo cuerpo choca con el email ya existente en lugar de duplicarlo.
  const sinClave = await peticion(app.baseUrl, '/admin/usuarios', {
    method: 'POST', token, body: cuerpo,
  });
  assert.equal(sinClave.estado, 409);
  assert.equal(sinClave.cuerpo.error.codigo, 'EMAIL_YA_REGISTRADO');
});
