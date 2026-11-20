import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

async function sesionConRol(app, rol, nombre = `Persona ${rol}`) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

test('la cola administrativa de vehículos no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/admin/vehiculos');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const { token } = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/admin/vehiculos', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.vehiculos, undefined);
  }

  const administrador = await sesionConRol(app, 'administrador');
  const permitido = await peticion(app.baseUrl, '/admin/vehiculos', {
    token: administrador.token,
  });
  assert.equal(permitido.estado, 200);
  assert.deepEqual(permitido.cuerpo, { vehiculos: [], siguienteCursor: null, total: 0 });
});

test('el caso de uso de vehículos también rechaza roles ajenos fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    await assert.rejects(
      app.casosConductores.listarVehiculosAdministracion({
        actor: { id: `actor-${rol}`, rol },
      }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }
});

test('la cola de vehículos no expone documentos, referencias ni datos personales', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const chofer = await sesionConRol(app, 'chofer', 'Chofer Privacidad');
  const referenciaLicencia = `ruta-interna-${randomUUID()}`;
  assert.equal((await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT',
    token: chofer.token,
    body: { telefono: '+54 11 1234-5678' },
  })).estado, 200);
  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST',
    token: chofer.token,
    body: {
      tipo: 'auto', patente: 'CC123CC', marca: 'Fiat', modelo: 'Cronos',
      anio: 2021, capacidadPasajeros: 4, accesible: false,
    },
  });
  assert.equal(vehiculo.estado, 201, JSON.stringify(vehiculo.cuerpo));
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;
  assert.equal((await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer.token,
    body: { referencia: referenciaLicencia, venceEn: '2090-12-31' },
  })).estado, 200);
  for (const tipo of ['seguro', 'cedula']) {
    assert.equal((await peticion(app.baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT',
        token: chofer.token,
        body: { referencia: `referencia-${tipo}-${randomUUID()}`, venceEn: '2090-12-31' },
      })).estado, 200);
  }

  const administrador = await sesionConRol(app, 'administrador');
  const respuesta = await peticion(app.baseUrl, '/admin/vehiculos', {
    token: administrador.token,
  });
  assert.equal(respuesta.estado, 200);
  assert.equal(respuesta.cuerpo.vehiculos.length, 1);

  const [vehiculoPublico] = respuesta.cuerpo.vehiculos;
  assert.deepEqual(Object.keys(vehiculoPublico).sort(), [
    'accesible', 'actualizadoEn', 'anio', 'capacidadPasajeros', 'cedulaVigente',
    'conductorNombre', 'conductorUsuarioId', 'creadoEn', 'documentacionCompleta',
    'estadoHabilitacion', 'id', 'licenciaVigente', 'marca', 'modelo',
    'motivoHabilitacion', 'patente', 'seguroVigente', 'tipo',
  ]);
  assert.equal(vehiculoPublico.id, vehiculoId);
  assert.equal(vehiculoPublico.conductorUsuarioId, chofer.usuario.id);
  assert.equal(vehiculoPublico.conductorNombre, 'Chofer Privacidad');
  assert.equal(vehiculoPublico.documentacionCompleta, true);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'token', 'referencia',
    'documentos', 'conductorId', 'email', 'telefono', 'latitud', 'longitud',
    'ruta-interna-',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
