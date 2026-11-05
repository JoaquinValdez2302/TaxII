import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion, registrarYEntrar,
} from '../ayudas/app.js';

const vehiculoBase = {
  tipo: 'auto', patente: 'AB123CD', marca: 'Toyota', modelo: 'Etios',
  anio: 2020, capacidadPasajeros: 4, accesible: true,
};
const fechaDocumento = { referencia: 'archivo-externo-sin-datos-personales', venceEn: '2090-12-31' };
const BASE = { latitud: -34.6037, longitud: -58.3816 };

async function prepararConductorConPosicion(app) {
  const chofer = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });
  const pasajero = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  const adminToken = loginAdmin.cuerpo.tokens.acceso;

  await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: chofer.token, body: { telefono: '+54 11 1234-5678' },
  });
  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token, body: vehiculoBase,
  });
  assert.equal(vehiculo.estado, 201);
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer.token, body: fechaDocumento,
  });
  for (const tipo of ['seguro', 'cedula']) {
    await peticion(app.baseUrl, `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
      method: 'PUT', token: chofer.token, body: fechaDocumento,
    });
  }
  await peticion(app.baseUrl, `/conductores/${chofer.usuario.id}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Licencia y datos verificados' },
  });
  await peticion(app.baseUrl, `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Documentos verificados' },
  });
  await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });

  const ingesta = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, body: { ...BASE, exactitudMetros: 5 },
  });
  assert.equal(ingesta.estado, 200);

  return { chofer, pasajero, adminToken };
}

test('un pasajero no accede a la ubicación de un conductor, ni operando rutas de chofer', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const { chofer, pasajero } = await prepararConductorConPosicion(app);

  const ajena = await peticion(app.baseUrl, `/ubicaciones/conductores/${chofer.usuario.id}`, {
    token: pasajero.token,
  });
  assert.equal(ajena.estado, 403);

  const ingesta = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: pasajero.token, body: { ...BASE },
  });
  assert.equal(ingesta.estado, 403);
  assert.equal(ingesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const propia = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    token: pasajero.token,
  });
  assert.equal(propia.estado, 403);

  const cercanos = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}`, {
      token: pasajero.token,
    });
  assert.equal(cercanos.estado, 403);
});

test('la búsqueda de cercanos no filtra coordenadas ni campos internos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const { chofer, adminToken } = await prepararConductorConPosicion(app);

  const propia = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    token: chofer.token,
  });
  assert.equal(propia.estado, 200);
  assert.equal('geohash' in propia.cuerpo.posicion, false);

  const cercanos = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}&radio=1000`, {
      token: adminToken,
    });
  assert.equal(cercanos.estado, 200);
  assert.equal(cercanos.cuerpo.candidatos.length, 1);
  const candidato = cercanos.cuerpo.candidatos[0];
  assert.equal(candidato.conductorUsuarioId, chofer.usuario.id);
  for (const campo of ['latitud', 'longitud', 'geohash', 'registradaEn', 'recibidaEn']) {
    assert.equal(campo in candidato, false, `el campo ${campo} no debe exponerse`);
  }
});

test('rutas sin autenticación responden 401 y campos desconocidos se rechazan', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const { chofer } = await prepararConductorConPosicion(app);

  const sinToken = await peticion(app.baseUrl, '/ubicaciones/conductores/me');
  assert.equal(sinToken.estado, 401);

  const campoExtrano = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, body: { ...BASE, geohash: '69y7pk' },
  });
  assert.equal(campoExtrano.estado, 400);
  assert.equal(campoExtrano.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const coordenadasInvalidas = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, body: { latitud: 91, longitud: -58.3816 },
  });
  assert.equal(coordenadasInvalidas.estado, 400);
});
