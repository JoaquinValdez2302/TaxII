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

async function preparar(app) {
  const chofer = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });
  const pasajero = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  return { chofer, pasajero, admin: { token: loginAdmin.cuerpo.tokens.acceso, usuario: loginAdmin.cuerpo.usuario } };
}

async function crearBase(app, sesion) {
  const perfil = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesion.token, body: { telefono: '+54 11 1234-5678' },
  });
  assert.equal(perfil.estado, 200);
  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesion.token,
    body: { ...vehiculoBase, patente: `AB${String(randomUUID()).replace(/\D/g, '').slice(0, 5).padEnd(5, '0')}` },
  });
  assert.equal(vehiculo.estado, 201);
  return vehiculo.cuerpo.vehiculo.id;
}

async function conectar(app, sesion, vehiculoId, adminToken) {
  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: sesion.token, body: fechaDocumento,
  });
  for (const tipo of ['seguro', 'cedula']) {
    const documento = await peticion(app.baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT', token: sesion.token, body: fechaDocumento,
      });
    assert.equal(documento.estado, 200);
  }
  const habilitarConductor = await peticion(app.baseUrl,
    `/conductores/${sesion.usuario.id}/habilitacion`, {
      method: 'PATCH', token: adminToken,
      body: { estado: 'habilitado', motivo: 'Licencia y datos verificados' },
    });
  assert.equal(habilitarConductor.estado, 200);
  const habilitarVehiculo = await peticion(app.baseUrl,
    `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
      method: 'PATCH', token: adminToken,
      body: { estado: 'habilitado', motivo: 'Documentos verificados' },
    });
  assert.equal(habilitarVehiculo.estado, 200);
  const disponibilidad = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesion.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  assert.equal(disponibilidad.estado, 200);
}

function cuerpoPosicion(latitud = BASE.latitud, longitud = BASE.longitud, registradaEn) {
  return { latitud, longitud, exactitudMetros: 5, rumbo: 90, registradaEn };
}

test('flujo M4: ingesta, consulta propia y de operador, TTL y privacidad', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);

  const sinConectar = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token, body: cuerpoPosicion(),
  });
  assert.equal(sinConectar.estado, 409);
  assert.equal(sinConectar.cuerpo.error.codigo, 'CONDUCTOR_NO_CONECTADO');

  const vehiculoId = await crearBase(app, sesiones.chofer);
  await conectar(app, sesiones.chofer, vehiculoId, sesiones.admin.token);

  const ingesta = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token, body: cuerpoPosicion(),
  });
  assert.equal(ingesta.estado, 200);
  assert.equal(ingesta.cuerpo.posicion.latitud, BASE.latitud);
  assert.equal('geohash' in ingesta.cuerpo.posicion, false);

  const propia = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    token: sesiones.chofer.token,
  });
  assert.equal(propia.estado, 200);
  assert.equal(propia.cuerpo.posicion.conductorUsuarioId, sesiones.chofer.usuario.id);

  const comoAdmin = await peticion(app.baseUrl,
    `/ubicaciones/conductores/${sesiones.chofer.usuario.id}`, {
      token: sesiones.admin.token,
    });
  assert.equal(comoAdmin.estado, 200);
  assert.equal(comoAdmin.cuerpo.posicion.conductorUsuarioId, sesiones.chofer.usuario.id);

  const comoPasajero = await peticion(app.baseUrl,
    `/ubicaciones/conductores/${sesiones.chofer.usuario.id}`, {
      token: sesiones.pasajero.token,
    });
  assert.equal(comoPasajero.estado, 403);
  assert.equal(comoPasajero.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const inexistente = await peticion(app.baseUrl,
    `/ubicaciones/conductores/${randomUUID()}`, {
      token: sesiones.admin.token,
    });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'POSICION_NO_REGISTRADA');

  const pasajeroIngesta = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.pasajero.token, body: cuerpoPosicion(),
  });
  assert.equal(pasajeroIngesta.estado, 403);
});

test('la ingesta rechaza posiciones fuera de orden y marcas temporales inválidas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);
  await conectar(app, sesiones.chofer, vehiculoId, sesiones.admin.token);

  const primera = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token,
    body: cuerpoPosicion(BASE.latitud, BASE.longitud, '2026-11-05T12:00:00.000Z'),
  });
  assert.equal(primera.estado, 200);

  const futura = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token,
    body: cuerpoPosicion(BASE.latitud, BASE.longitud, '2099-11-05T12:00:00.000Z'),
  });
  assert.equal(futura.estado, 400);
  assert.equal(futura.cuerpo.error.codigo, 'MARCA_TEMPORAL_INVALIDA');

  const vieja = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token,
    body: cuerpoPosicion(BASE.latitud, BASE.longitud, '2026-11-05T11:00:00.000Z'),
  });
  assert.equal(vieja.estado, 409);
  assert.equal(vieja.cuerpo.error.codigo, 'POSICION_ANTIGUA');

  const vigente = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    token: sesiones.chofer.token,
  });
  assert.equal(vigente.cuerpo.posicion.registradaEn, '2026-11-05T12:00:00.000Z');
});

test('cercanos devuelve conductores por radio y tipo, sin exponer coordenadas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  const sesionAdmin = { token: loginAdmin.cuerpo.tokens.acceso };

  const pasajero = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });
  const cercano = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });
  const lejano = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });

  for (const chofer of [cercano, lejano]) {
    const vehiculoId = await crearBase(app, chofer);
    await conectar(app, chofer, vehiculoId, sesionAdmin.token);
  }

  await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: cercano.token, body: cuerpoPosicion(),
  });
  await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: lejano.token,
    body: cuerpoPosicion(BASE.latitud + 0.02, BASE.longitud),
  });

  const comoPasajero = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}&radio=1000`, {
      token: pasajero.token,
    });
  assert.equal(comoPasajero.estado, 403);

  const cercanos = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}&radio=1000&tipoVehiculo=auto`, {
      token: sesionAdmin.token,
    });
  assert.equal(cercanos.estado, 200);
  assert.equal(cercanos.cuerpo.candidatos.length, 1);
  assert.equal(cercanos.cuerpo.candidatos[0].conductorUsuarioId, cercano.usuario.id);
  assert.equal('latitud' in cercanos.cuerpo.candidatos[0], false);
  assert.equal('longitud' in cercanos.cuerpo.candidatos[0], false);

  const todos = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}&radio=5000&tipoVehiculo=auto`, {
      token: sesionAdmin.token,
    });
  assert.equal(todos.estado, 200);
  assert.equal(todos.cuerpo.candidatos.length, 2);

  const tipoIncompatible = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${BASE.latitud}&longitud=${BASE.longitud}&radio=5000&tipoVehiculo=moto`, {
      token: sesionAdmin.token,
    });
  assert.equal(tipoIncompatible.estado, 200);
  assert.equal(tipoIncompatible.cuerpo.candidatos.length, 0);
});

test('el conteo de cercanos lo ve el pasajero y no expone ningún conductor', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  const sesionAdmin = { token: loginAdmin.cuerpo.tokens.acceso };
  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const ruta = `/ubicaciones/cercanos/conteo?latitud=${BASE.latitud}&longitud=${BASE.longitud}`;

  // Sin nadie conectado el pasajero ve cero, que es justamente el caso en que conviene
  // decírselo antes de que pida el viaje y espere.
  const vacio = await peticion(app.baseUrl, ruta, { token: pasajero.token });
  assert.equal(vacio.estado, 200);
  assert.equal(vacio.cuerpo.cantidad, 0);
  assert.equal(vacio.cuerpo.topeAlcanzado, false);

  const chofer = await registrarYEntrar(app, {
    email: `chofer-${randomUUID()}@test.local`, rol: 'chofer',
  });
  const vehiculoId = await crearBase(app, chofer);
  await conectar(app, chofer, vehiculoId, sesionAdmin.token);
  await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, body: cuerpoPosicion(),
  });

  const conUno = await peticion(app.baseUrl, ruta, { token: pasajero.token });
  assert.equal(conUno.estado, 200);
  assert.equal(conUno.cuerpo.cantidad, 1);

  // Lo que el pasajero no obtiene es ningún dato del conductor: ni la lista, ni una posición,
  // ni un identificador. El conteo es el único tramo de la búsqueda que no exige ser personal.
  assert.deepEqual(
    Object.keys(conUno.cuerpo).sort(),
    ['cantidad', 'origen', 'radio', 'topeAlcanzado'],
  );

  // El filtro de tipo sigue valiendo: el auto del chofer no cuenta para quien pide una moto.
  const comoMoto = await peticion(app.baseUrl, `${ruta}&tipoVehiculo=moto`, {
    token: pasajero.token,
  });
  assert.equal(comoMoto.cuerpo.cantidad, 0);

  // El radio no se puede pasar por la consulta: lo decide la configuración del sistema.
  const conRadio = await peticion(app.baseUrl, `${ruta}&radio=50000`, { token: pasajero.token });
  assert.equal(conRadio.estado, 400);

  // Un chofer no tiene por qué saber cuántos competidores tiene cerca.
  const comoChofer = await peticion(app.baseUrl, ruta, { token: chofer.token });
  assert.equal(comoChofer.estado, 403);
});

test('ETA y geocodificación responden de forma determinista', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const pasajero = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });

  const eta = await peticion(app.baseUrl,
    `/ubicaciones/eta?origenLatitud=${BASE.latitud}&origenLongitud=${BASE.longitud}` +
    `&destinoLatitud=${BASE.latitud - 0.01}&destinoLongitud=${BASE.longitud}`, {
      token: pasajero.token,
    });
  assert.equal(eta.estado, 200);
  assert.ok(eta.cuerpo.distanciaMetros > 1_000);
  assert.ok(eta.cuerpo.duracionSegundos > 100);

  const cero = await peticion(app.baseUrl,
    `/ubicaciones/eta?origenLatitud=${BASE.latitud}&origenLongitud=${BASE.longitud}` +
    `&destinoLatitud=${BASE.latitud}&destinoLongitud=${BASE.longitud}`, {
      token: pasajero.token,
    });
  assert.equal(cero.estado, 200);
  assert.equal(cero.cuerpo.distanciaMetros, 0);
  assert.equal(cero.cuerpo.duracionSegundos, 1);

  const primera = await peticion(app.baseUrl, '/ubicaciones/geocodificar', {
    method: 'POST', token: pasajero.token, body: { direccion: 'Av. Siempre Viva 742' },
  });
  assert.equal(primera.estado, 200);
  const segunda = await peticion(app.baseUrl, '/ubicaciones/geocodificar', {
    method: 'POST', token: pasajero.token, body: { direccion: 'Av. Siempre Viva 742' },
  });
  assert.deepEqual(segunda.cuerpo, primera.cuerpo);

  const vacia = await peticion(app.baseUrl, '/ubicaciones/geocodificar', {
    method: 'POST', token: pasajero.token, body: { direccion: '  ' },
  });
  assert.equal(vacia.estado, 400);
});
