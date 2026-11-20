import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import { Conductor, Vehiculo } from '../../src/dominio/conductores/modelos.js';

async function iniciarSesion(app, {
  email = `${randomUUID()}@taxii.test`, nombre = 'Persona de prueba',
  rol = 'pasajero', estado = 'activo',
} = {}) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre, rol,
  });
  if (estado !== 'activo') {
    await app.repositorios.usuarios.actualizarEstado(usuario.id, estado, new Date());
  }
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

async function crearPerfil(app, sesion, telefono = '+54 11 5555-1234') {
  const respuesta = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesion.token, body: { telefono },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.perfil;
}

async function fijarPerfil(app, usuarioId, cambios) {
  const perfil = await app.repositorios.conductores.buscarPerfilPorUsuario(usuarioId);
  await app.repositorios.conductores.guardarPerfil(new Conductor({ ...perfil, ...cambios }));
}

async function crearVehiculo(app, sesion, patente) {
  const respuesta = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST',
    token: sesion.token,
    body: {
      tipo: 'auto', patente, marca: 'Toyota', modelo: 'Etios',
      anio: 2020, capacidadPasajeros: 4, accesible: false,
    },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.vehiculo;
}

async function prepararCola(app) {
  const admin = await iniciarSesion(app, {
    email: 'admin-admin@taxii.test', nombre: 'Administradora', rol: 'administrador',
  });
  const chofer1 = await iniciarSesion(app, {
    email: 'chofer-uno@taxii.test', nombre: 'Chofer Uno', rol: 'chofer',
  });
  const chofer2 = await iniciarSesion(app, {
    email: 'chofer-dos@taxii.test', nombre: 'Chofer Dos', rol: 'chofer',
  });
  const chofer3 = await iniciarSesion(app, {
    email: 'chofer-tres@taxii.test', nombre: 'Chofer Tres', rol: 'chofer',
  });

  await crearPerfil(app, chofer1, '+54 11 4444-3333');
  const vehiculo1 = await crearVehiculo(app, chofer1, 'AA111AA');
  await crearVehiculo(app, chofer1, 'AA222AA');
  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer1.token,
    body: { referencia: 'licencia-uno', venceEn: '2090-12-31' },
  });

  await crearPerfil(app, chofer2, '+54 11 5555-4444');
  await crearVehiculo(app, chofer2, 'BB111BB');
  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer2.token,
    body: { referencia: 'licencia-vencida', venceEn: '2000-01-01' },
  });

  await crearPerfil(app, chofer3, '+54 11 6666-5555');

  const aprobado = await app.repositorios.conductores.buscarVehiculo(vehiculo1.id);
  await app.repositorios.conductores.guardarVehiculo(new Vehiculo({
    ...aprobado, estadoHabilitacion: 'habilitado',
  }));

  await fijarPerfil(app, chofer1.usuario.id, {
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-01-01T10:00:00.000Z'),
    estadoHabilitacion: 'pendiente',
    estadoOperativo: 'desconectado',
  });
  await fijarPerfil(app, chofer2.usuario.id, {
    creadoEn: new Date('2026-02-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-02-01T10:00:00.000Z'),
    estadoHabilitacion: 'observado',
    estadoOperativo: 'disponible',
  });
  await fijarPerfil(app, chofer3.usuario.id, {
    creadoEn: new Date('2026-03-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-03-01T10:00:00.000Z'),
    estadoHabilitacion: 'habilitado',
    estadoOperativo: 'no_disponible',
  });
  await app.repositorios.usuarios.actualizarEstado(chofer3.usuario.id, 'bloqueado', new Date());

  return { admin, chofer1, chofer2, chofer3, vehiculo1 };
}

test('GET /admin/conductores lista la cola con identidad, conteos y paginación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const { admin, chofer1, chofer2, chofer3 } = await prepararCola(app);

  const respuesta = await peticion(app.baseUrl, '/admin/conductores', {
    token: admin.token,
  });

  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 3);
  assert.equal(respuesta.cuerpo.siguienteCursor, null);
  assert.deepEqual(
    respuesta.cuerpo.conductores.map((conductor) => conductor.usuarioId),
    [chofer1.usuario.id, chofer2.usuario.id, chofer3.usuario.id],
  );

  const [primero, segundo, tercero] = respuesta.cuerpo.conductores;
  assert.deepEqual(Object.keys(primero).sort(), [
    'actualizadoEn', 'creadoEn', 'email', 'estadoHabilitacion', 'estadoOperativo',
    'estadoUsuario', 'licenciaVigente', 'motivoHabilitacion', 'nombre', 'telefono',
    'usuarioId', 'vehiculos', 'vehiculosPendientes',
  ]);
  assert.equal(primero.nombre, 'Chofer Uno');
  assert.equal(primero.email, 'chofer-uno@taxii.test');
  assert.equal(primero.telefono, '+54 11 4444-3333');
  assert.equal(primero.estadoUsuario, 'activo');
  assert.equal(primero.estadoHabilitacion, 'pendiente');
  assert.equal(primero.motivoHabilitacion, null);
  assert.equal(primero.estadoOperativo, 'desconectado');
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.vehiculos, 2);
  assert.equal(primero.vehiculosPendientes, 1);
  assert.equal(primero.creadoEn, '2026-01-01T10:00:00.000Z');
  assert.equal(primero.actualizadoEn, '2026-01-01T10:00:00.000Z');

  assert.equal(segundo.licenciaVigente, false);
  assert.equal(segundo.vehiculos, 1);
  assert.equal(segundo.vehiculosPendientes, 1);
  assert.equal(segundo.estadoOperativo, 'disponible');

  assert.equal(tercero.estadoUsuario, 'bloqueado');
  assert.equal(tercero.vehiculos, 0);
  assert.equal(tercero.vehiculosPendientes, 0);

  const serializado = JSON.stringify(respuesta.cuerpo);
  assert.equal(serializado.includes('hashContrasena'), false);
  assert.equal(serializado.includes('contrasena'), false);
  assert.equal(serializado.includes('token'), false);

  const primeraPagina = await peticion(app.baseUrl, '/admin/conductores?limite=2', {
    token: admin.token,
  });
  assert.equal(primeraPagina.estado, 200);
  assert.equal(primeraPagina.cuerpo.conductores.length, 2);
  assert.equal(primeraPagina.cuerpo.total, 3);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '2');

  const segundaPagina = await peticion(app.baseUrl,
    `/admin/conductores?limite=2&cursor=${primeraPagina.cuerpo.siguienteCursor}`, {
      token: admin.token,
    });
  assert.equal(segundaPagina.estado, 200);
  assert.equal(segundaPagina.cuerpo.conductores.length, 1);
  assert.equal(segundaPagina.cuerpo.conductores[0].usuarioId, chofer3.usuario.id);
  assert.equal(segundaPagina.cuerpo.total, 3);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);

  const observados = await peticion(app.baseUrl,
    '/admin/conductores?estadoHabilitacion=observado', { token: admin.token });
  assert.equal(observados.estado, 200);
  assert.equal(observados.cuerpo.total, 1);
  assert.equal(observados.cuerpo.conductores[0].usuarioId, chofer2.usuario.id);

  const disponibles = await peticion(app.baseUrl,
    '/admin/conductores?estadoOperativo=disponible', { token: admin.token });
  assert.equal(disponibles.estado, 200);
  assert.equal(disponibles.cuerpo.total, 1);
  assert.equal(disponibles.cuerpo.conductores[0].usuarioId, chofer2.usuario.id);

  const combinados = await peticion(app.baseUrl,
    '/admin/conductores?estadoHabilitacion=pendiente&estadoOperativo=disponible', {
      token: admin.token,
    });
  assert.equal(combinados.estado, 200);
  assert.equal(combinados.cuerpo.total, 0);
  assert.deepEqual(combinados.cuerpo.conductores, []);
  assert.equal(combinados.cuerpo.siguienteCursor, null);
});

test('GET /admin/conductores exige administrador y valida la query', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await iniciarSesion(app, {
    email: 'admin-validacion@taxii.test', rol: 'administrador',
  });
  const operador = await iniciarSesion(app, {
    email: 'operador-validacion@taxii.test', rol: 'operador',
  });
  const chofer = await iniciarSesion(app, {
    email: 'chofer-validacion@taxii.test', rol: 'chofer',
  });
  const pasajero = await iniciarSesion(app, {
    email: 'pasajero-validacion@taxii.test', rol: 'pasajero',
  });

  const sinToken = await peticion(app.baseUrl, '/admin/conductores');
  assert.equal(sinToken.estado, 401);

  for (const sesion of [operador, chofer, pasajero]) {
    const denegado = await peticion(app.baseUrl, '/admin/conductores', {
      token: sesion.token,
    });
    assert.equal(denegado.estado, 403);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }

  for (const cursor of ['abc', '-1', '', '1.5', '999999999999999999999']) {
    const respuesta = await peticion(app.baseUrl,
      `/admin/conductores?cursor=${encodeURIComponent(cursor)}`, {
        token: admin.token,
      });
    assert.equal(respuesta.estado, 400, `cursor ${JSON.stringify(cursor)}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'CURSOR_INVALIDO');
  }

  for (const limite of ['0', '101', '-1']) {
    const respuesta = await peticion(app.baseUrl, `/admin/conductores?limite=${limite}`, {
      token: admin.token,
    });
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.cuerpo.error.codigo, 'LIMITE_INVALIDO');
  }

  const limiteNoNumerico = await peticion(app.baseUrl, '/admin/conductores?limite=abc', {
    token: admin.token,
  });
  assert.equal(limiteNoNumerico.estado, 400);
  assert.equal(limiteNoNumerico.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const filtroInvalido = await peticion(app.baseUrl,
    '/admin/conductores?estadoHabilitacion=inexistente', { token: admin.token });
  assert.equal(filtroInvalido.estado, 400);
  assert.equal(filtroInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const campoDesconocido = await peticion(app.baseUrl, '/admin/conductores?orden=desc', {
    token: admin.token,
  });
  assert.equal(campoDesconocido.estado, 400);
  assert.equal(campoDesconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const valido = await peticion(app.baseUrl,
    '/admin/conductores?estadoHabilitacion=pendiente&estadoOperativo=desconectado&limite=20&cursor=0', {
      token: admin.token,
    });
  assert.equal(valido.estado, 200);
  assert.deepEqual(valido.cuerpo, { conductores: [], siguienteCursor: null, total: 0 });
});
