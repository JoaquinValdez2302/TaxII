import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioViajesMemoria } from '../../src/infra/memoria/clientes/servicioViajesMemoria.js';
import {
  crearAppDePrueba,
  crearUsuarioDirecto,
  peticion,
  registrarYEntrar,
} from '../ayudas/app.js';

async function crearClienteConPerfil(app, email) {
  const sesion = await registrarYEntrar(app, { email });
  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: {},
  });
  return sesion;
}

async function entrarComoOperador(app, email) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email,
    rol: 'operador',
    nombre: 'Operador de prueba',
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena: 'Password123!' },
  });
  return { usuario, token: login.cuerpo.tokens.acceso };
}

async function enviarCrudo(baseUrl, ruta, cuerpo, { method = 'POST', token, headers = {} } = {}) {
  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: cuerpo,
  });
  const texto = await respuesta.text();
  return {
    estado: respuesta.status,
    cuerpo: texto ? JSON.parse(texto) : null,
    encabezados: respuesta.headers,
  };
}

test('sólo un pasajero puede administrar su perfil de cliente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const chofer = await registrarYEntrar(app, {
    email: 'chofer-clientes@ejemplo.com',
    rol: 'chofer',
  });

  const consulta = await peticion(app.baseUrl, '/clientes/me', { token: chofer.token });
  assert.equal(consulta.estado, 403);
  assert.equal(consulta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const alta = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: chofer.token,
    body: {},
  });
  assert.equal(alta.estado, 403);
  assert.equal(alta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
});

test('un pasajero no puede consultar el perfil de otro cliente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await crearClienteConPerfil(app, 'propio@ejemplo.com');
  const segundo = await crearClienteConPerfil(app, 'ajeno@ejemplo.com');

  for (const ruta of [
    `/clientes/${segundo.usuario.id}`,
    `/clientes/${segundo.usuario.id}/estado-cuenta`,
  ]) {
    const respuesta = await peticion(app.baseUrl, ruta, { token: primero.token });
    assert.equal(respuesta.estado, 403);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }
});

test('un operador puede consultar clientes pero no administrar perfiles', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const cliente = await crearClienteConPerfil(app, 'cliente-operador@ejemplo.com');
  const operador = await entrarComoOperador(app, 'operador-clientes@ejemplo.com');

  const perfil = await peticion(app.baseUrl, `/clientes/${cliente.usuario.id}`, {
    token: operador.token,
  });
  assert.equal(perfil.estado, 200);
  assert.equal(perfil.cuerpo.usuario.id, cliente.usuario.id);
  assert.equal(perfil.cuerpo.perfil.usuarioId, cliente.usuario.id);

  const estado = await peticion(
    app.baseUrl,
    `/clientes/${cliente.usuario.id}/estado-cuenta`,
    { token: operador.token },
  );
  assert.equal(estado.estado, 200);
  assert.equal(estado.cuerpo.usuarioId, cliente.usuario.id);

  const alta = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: operador.token,
    body: {},
  });
  assert.equal(alta.estado, 403);
  assert.equal(alta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
});

test('no permite operar direcciones de otro cliente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await crearClienteConPerfil(app, 'direccion-propia@ejemplo.com');
  const segundo = await crearClienteConPerfil(app, 'direccion-ajena@ejemplo.com');

  const direccion = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token: primero.token,
    body: { etiqueta: 'Casa', direccion: 'Calle 1' },
  });
  assert.equal(direccion.estado, 201);

  const intento = await peticion(
    app.baseUrl,
    `/clientes/me/direcciones/${direccion.cuerpo.direccion.id}`,
    {
      method: 'PATCH',
      token: segundo.token,
      body: { etiqueta: 'Robada' },
    },
  );
  assert.equal(intento.estado, 404);
  assert.equal(intento.cuerpo.error.codigo, 'DIRECCION_NO_ENCONTRADA');

  const eliminacion = await peticion(
    app.baseUrl,
    `/clientes/me/direcciones/${direccion.cuerpo.direccion.id}`,
    { method: 'DELETE', token: segundo.token },
  );
  assert.equal(eliminacion.estado, 404);
  assert.equal(eliminacion.cuerpo.error.codigo, 'DIRECCION_NO_ENCONTRADA');
});

test('rechaza calificar un viaje ajeno', async (t) => {
  const servicioViajes = crearServicioViajesMemoria();
  const app = await crearAppDePrueba({}, { servicioViajes });
  t.after(() => app.cerrar());

  const primero = await crearClienteConPerfil(app, 'califica-propio@ejemplo.com');
  const segundo = await crearClienteConPerfil(app, 'califica-ajeno@ejemplo.com');
  const viajeId = randomUUID();

  servicioViajes.agregarViaje({
    id: viajeId,
    usuarioId: segundo.usuario.id,
    conductorId: randomUUID(),
    estado: 'finalizado',
  });

  const respuesta = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token: primero.token,
    body: { viajeId, puntaje: 5 },
  });
  assert.equal(respuesta.estado, 403);
  assert.equal(respuesta.cuerpo.error.codigo, 'VIAJE_NO_PERTENECE_AL_CLIENTE');
});

test('rechaza contaminación de prototipos en perfiles y direcciones', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'proto-clientes@ejemplo.com' });

  const payloadPerfil =
    '{"telefono":"+54 11 5555-1234","__proto__":{"contaminado":true}}';
  const perfil = await enviarCrudo(app.baseUrl, '/clientes/me', payloadPerfil, {
    method: 'PUT',
    token: sesion.token,
  });
  assert.equal(perfil.estado, 400);
  assert.equal(perfil.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: {},
  });

  const payloadDireccion =
    '{"etiqueta":"Casa","direccion":"Calle 1","constructor":{"prototype":{"contaminado":true}}}';
  const direccion = await enviarCrudo(
    app.baseUrl,
    '/clientes/me/direcciones',
    payloadDireccion,
    { token: sesion.token },
  );
  assert.equal(direccion.estado, 400);
  assert.equal(direccion.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  assert.equal({}.contaminado, undefined);
  assert.equal(Object.prototype.contaminado, undefined);
});

test('no expone hashes ni secretos en las respuestas de clientes', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await crearClienteConPerfil(app, 'sin-secretos-clientes@ejemplo.com');
  const respuesta = await peticion(app.baseUrl, '/clientes/me', { token: sesion.token });
  const serializado = JSON.stringify(respuesta.cuerpo);

  for (const prohibido of ['hashContrasena', 'hash_contrasena', 'Password123!']) {
    assert.equal(serializado.includes(prohibido), false, `se filtró ${prohibido}`);
  }
});
