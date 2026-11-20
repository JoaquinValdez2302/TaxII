import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import {
  conductorListo, sesionAdministrador, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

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

test('el historial del chofer no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/conductores/me/viajes');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'operador', 'administrador']) {
    const { token } = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/conductores/me/viajes', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.viajes, undefined);
  }

  const chofer = await sesionConRol(app, 'chofer');
  assert.equal((await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: chofer.token, body: { telefono: '+54 11 1234-5678' },
  })).estado, 200);
  const permitido = await peticion(app.baseUrl, '/conductores/me/viajes', {
    token: chofer.token,
  });
  assert.equal(permitido.estado, 200, JSON.stringify(permitido.cuerpo));
  assert.deepEqual(permitido.cuerpo, { viajes: [], siguienteCursor: null });
});

test('el caso de uso de M3 rechaza roles ajenos fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  for (const rol of ['pasajero', 'operador', 'administrador']) {
    await assert.rejects(
      app.casosConductores.listarHistorialViajes({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'USUARIO_NO_ES_CONDUCTOR' && error.estadoHttp === 403,
      `rol ${rol}`,
    );
  }
});

test('el historial no expone hashes, códigos ni datos personales del pasajero', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const administrador = await sesionAdministrador(app);
  const chofer = await conductorListo(app, administrador.token);
  const { viaje, cliente } = await viajeAsignado(app, { admin: administrador, chofer });

  // Emitir el código deja un hash en la base: el historial no debe arrastrarlo.
  const emision = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  assert.equal(emision.estado, 201, JSON.stringify(emision.cuerpo));

  const respuesta = await peticion(app.baseUrl, '/conductores/me/viajes', {
    token: chofer.token,
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.viajes.length, 1);

  const [item] = respuesta.cuerpo.viajes;
  assert.equal(item.id, viaje.id);
  assert.equal(item.conductorId, chofer.usuario.id);
  assert.equal(item.usuarioId, cliente.usuario.id);
  assert.deepEqual(Object.keys(item).sort(), [
    'capacidadPasajeros', 'conductorId', 'creadoEn', 'destino', 'estado', 'estimacion',
    'finalizadoEn', 'id', 'origen', 'recorrido', 'usuarioId',
  ]);
  assert.equal('codigoEmitido' in item, false);
  assert.equal('codigoHash' in item, false);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'codigoHash', 'codigo_hash', 'hashContrasena', 'contrasena', 'refresh',
    'access', 'sesion', '@taxii.test', '@test.local', 'Persona', '+54 11',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('el historial rechaza campos desconocidos y contaminación de prototipo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const chofer = await sesionConRol(app, 'chofer');
  for (const consulta of [
    '?desconocido=1',
    '?__proto__=administrador',
    '?__proto__[rol]=administrador',
    '?constructor[prototype][rol]=administrador',
  ]) {
    const respuesta = await peticion(app.baseUrl, `/conductores/me/viajes${consulta}`, {
      token: chofer.token,
    });
    assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.viajes, undefined, `consulta ${consulta}`);
  }

  // La contaminación no debe alterar el prototipo global.
  assert.equal({}.rol, undefined);
});

test('un pasajero no puede usar el historial del chofer para espiar un viaje', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const administrador = await sesionAdministrador(app);
  const chofer = await conductorListo(app, administrador.token);
  const { cliente } = await viajeAsignado(app, { admin: administrador, chofer });
  assert.ok(cliente.token);

  const ajeno = await sesionPasajero(app);
  const respuesta = await peticion(app.baseUrl, '/conductores/me/viajes', {
    token: ajeno.token,
  });
  assert.equal(respuesta.estado, 403);
  assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  assert.equal(respuesta.cuerpo.viajes, undefined);

  const delChofer = await peticion(app.baseUrl, '/conductores/me/viajes', {
    token: chofer.token,
  });
  assert.equal(delChofer.estado, 200);
  assert.equal(delChofer.cuerpo.viajes.length, 1);
});
