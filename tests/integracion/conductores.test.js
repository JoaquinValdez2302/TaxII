import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion, registrarYEntrar,
} from '../ayudas/app.js';
import { crearServicioViajesMemoria } from '../../src/infra/memoria/clientes/servicioViajesMemoria.js';
import { crearServicioViajesNoDisponible } from '../../src/infra/clientes/servicioViajesNoDisponible.js';

const vehiculoBase = {
  tipo: 'auto', patente: 'AB123CD', marca: 'Toyota', modelo: 'Etios',
  anio: 2020, capacidadPasajeros: 4, accesible: true,
};
const fechaDocumento = { referencia: 'archivo-externo-sin-datos-personales', venceEn: '2090-12-31' };

async function preparar(app) {
  const chofer = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });
  const otro = await registrarYEntrar(app, { email: `chofer-${randomUUID()}@test.local`, rol: 'chofer' });
  const pasajero = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });
  const pasajero2 = await registrarYEntrar(app, { email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero' });
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  return { chofer, otro, pasajero, pasajero2, admin: { token: loginAdmin.cuerpo.tokens.acceso } };
}

async function crearBase(app, chofer) {
  const perfil = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: chofer.token, body: { telefono: '+54 11 1234-5678' },
  });
  assert.equal(perfil.estado, 200);
  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token, body: vehiculoBase,
  });
  assert.equal(vehiculo.estado, 201);
  return vehiculo.cuerpo.vehiculo.id;
}

async function aprobar(app, sesiones, vehiculoId) {
  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: sesiones.chofer.token, body: fechaDocumento,
  });
  for (const tipo of ['seguro', 'cedula']) {
    const documento = await peticion(app.baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT', token: sesiones.chofer.token, body: fechaDocumento,
      });
    assert.equal(documento.estado, 200);
  }
  const habilitarConductor = await peticion(app.baseUrl,
    `/conductores/${sesiones.chofer.usuario.id}/habilitacion`, {
      method: 'PATCH', token: sesiones.admin.token,
      body: { estado: 'habilitado', motivo: 'Licencia y datos verificados' },
    });
  assert.equal(habilitarConductor.estado, 200);
  const habilitarVehiculo = await peticion(app.baseUrl,
    `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
      method: 'PATCH', token: sesiones.admin.token,
      body: { estado: 'habilitado', motivo: 'Documentos verificados' },
    });
  assert.equal(habilitarVehiculo.estado, 200);
}

test('flujo M3 completo: perfil, vehículos, documentos, habilitación y disponibilidad', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);

  const noHabilitado = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesiones.chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  assert.equal(noHabilitado.estado, 409);

  const aprobacionAnticipada = await peticion(app.baseUrl,
    `/conductores/${sesiones.chofer.usuario.id}/habilitacion`, {
      method: 'PATCH', token: sesiones.admin.token,
      body: { estado: 'habilitado', motivo: 'Revisión completa' },
    });
  assert.equal(aprobacionAnticipada.estado, 409);

  await aprobar(app, sesiones, vehiculoId);
  const disponible = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesiones.chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  assert.equal(disponible.estado, 200);
  assert.equal(disponible.cuerpo.perfil.estadoOperativo, 'disponible');

  const elegible = await app.casosConductores.evaluarCandidato({
    usuarioId: sesiones.chofer.usuario.id, tipo: 'auto', plazas: 4, accesible: true,
  });
  assert.equal(elegible.elegible, true);
  const incompatible = await app.casosConductores.evaluarCandidato({
    usuarioId: sesiones.chofer.usuario.id, tipo: 'moto', plazas: 1,
  });
  assert.equal(incompatible.elegible, false);

  const revisiones = await peticion(app.baseUrl, '/conductores/me/revisiones', {
    token: sesiones.chofer.token,
  });
  assert.equal(revisiones.cuerpo.revisiones.length, 2);
  const documentos = await peticion(app.baseUrl, '/conductores/me/documentos', {
    token: sesiones.chofer.token,
  });
  assert.equal(documentos.cuerpo.documentos.length, 3);
});

test('50 reclamos simultáneos al mismo conductor admiten sólo uno y liberar lo devuelve a disponible', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);
  await aprobar(app, sesiones, vehiculoId);
  await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesiones.chofer.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });

  const usuarioId = sesiones.chofer.usuario.id;
  const resultados = await Promise.all(Array.from({ length: 50 }, () =>
    app.casosConductores.reservar({ usuarioId, tipo: 'auto', plazas: 2 })));
  assert.equal(resultados.filter(Boolean).length, 1);
  assert.equal(await app.casosConductores.ocupar({ usuarioId }), true);
  assert.equal(await app.casosConductores.reservar({ usuarioId }), false);
  const mientrasOcupado = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesiones.chofer.token,
    body: { conectado: false, disponible: false },
  });
  assert.equal(mientrasOcupado.estado, 409);
  assert.equal(await app.casosConductores.liberar({ usuarioId }), true);
  // Idempotente: ya liberado, no hay transición que hacer.
  assert.equal(await app.casosConductores.liberar({ usuarioId }), false);
  // Y queda elegible otra vez, sin pasar por la pantalla de disponibilidad: cerrar un viaje
  // no es dejar de trabajar.
  assert.equal((await app.casosConductores.evaluarCandidato({ usuarioId })).elegible, true);
});

test('suspensión y actualización documental revocan disponibilidad hasta una nueva aprobación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);
  await aprobar(app, sesiones, vehiculoId);
  const datosDisponibles = { conectado: true, disponible: true, vehiculoId };
  await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesiones.chofer.token, body: datosDisponibles,
  });

  const suspender = await peticion(app.baseUrl,
    `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
      method: 'PATCH', token: sesiones.admin.token,
      body: { estado: 'suspendido', motivo: 'Inspección pendiente' },
    });
  assert.equal(suspender.estado, 200);
  assert.equal((await app.casosConductores.evaluarCandidato({
    usuarioId: sesiones.chofer.usuario.id,
  })).elegible, false);
  assert.equal((await peticion(app.baseUrl, '/conductores/me', {
    token: sesiones.chofer.token,
  })).cuerpo.perfil.estadoOperativo, 'no_disponible');

  const doc = await peticion(app.baseUrl,
    `/conductores/me/vehiculos/${vehiculoId}/documentos/seguro`, {
      method: 'PUT', token: sesiones.chofer.token,
      body: { referencia: 'seguro-nuevo', venceEn: '2091-12-31' },
    });
  assert.equal(doc.estado, 200);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    token: sesiones.chofer.token,
  })).cuerpo.vehiculos[0].estadoHabilitacion, 'pendiente');
});

test('propiedad, roles, errores y campos desconocidos se comprueban en el servidor', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);

  assert.equal((await peticion(app.baseUrl, '/conductores/me', {
    token: sesiones.pasajero.token,
  })).estado, 403);
  assert.equal((await peticion(app.baseUrl,
    `/conductores/${sesiones.chofer.usuario.id}`, {
      token: sesiones.otro.token,
    })).estado, 403);
  assert.equal((await peticion(app.baseUrl,
    `/conductores/me/vehiculos/${vehiculoId}`, {
      method: 'PATCH', token: sesiones.otro.token,
      body: { marca: 'Otra' },
    })).estado, 404);
  assert.equal((await peticion(app.baseUrl,
    `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
      method: 'PATCH', token: sesiones.chofer.token,
      body: { estado: 'habilitado', motivo: 'No tiene permiso' },
    })).estado, 403);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesiones.chofer.token,
    body: { ...vehiculoBase, campoDesconocido: true },
  })).estado, 400);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesiones.chofer.token,
    body: { ...vehiculoBase, patente: 'OT123CD', tipo: 'moto', capacidadPasajeros: 4 },
  })).estado, 400);
});

test('calificaciones: sólo después del viaje finalizado y para pasajeros del viaje compartido', async (t) => {
  const viajeId = randomUUID();
  const viajes = crearServicioViajesMemoria();
  const app = await crearAppDePrueba({}, { servicioViajes: viajes });
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  await crearBase(app, sesiones.chofer);
  viajes.agregarViaje({
    id: viajeId, conductorId: sesiones.chofer.usuario.id, estado: 'finalizado',
    clienteUsuarioIds: [sesiones.pasajero.usuario.id, sesiones.pasajero2.usuario.id],
  });
  const datos = { viajeId, clienteUsuarioId: sesiones.pasajero.usuario.id, puntaje: 5 };
  const primera = await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    method: 'POST', token: sesiones.chofer.token, body: datos,
  });
  assert.equal(primera.estado, 201);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    method: 'POST', token: sesiones.chofer.token, body: datos,
  })).estado, 409);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    method: 'POST', token: sesiones.chofer.token,
    body: { ...datos, clienteUsuarioId: randomUUID() },
  })).estado, 403);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    token: sesiones.chofer.token,
  })).cuerpo.calificaciones.length, 1);
  assert.equal((await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    method: 'POST', token: sesiones.chofer.token,
    body: { ...datos, clienteUsuarioId: sesiones.pasajero2.usuario.id, puntaje: 4 },
  })).estado, 201);
});

// Ver la nota equivalente en clientes.test.js: desde M6 el 503 sólo se alcanza inyectando el
// adaptador no disponible, porque la composición por defecto siempre cablea el servicio real.
test('sin servicio de viajes la calificación falla de manera explícita y controlada', async (t) => {
  const app = await crearAppDePrueba({}, {
    servicioViajes: crearServicioViajesNoDisponible(),
  });
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  await crearBase(app, sesiones.chofer);
  const resultado = await peticion(app.baseUrl, '/conductores/me/calificaciones', {
    method: 'POST', token: sesiones.chofer.token,
    body: { viajeId: randomUUID(), clienteUsuarioId: sesiones.pasajero.usuario.id, puntaje: 3 },
  });
  assert.equal(resultado.estado, 503);
  assert.equal(resultado.cuerpo.error.codigo, 'DEPENDENCIA_NO_DISPONIBLE');
});

test('idempotencia del alta de vehículos: la misma clave no duplica la patente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesiones.chofer.token, body: {},
  });
  const pedir = () => peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesiones.chofer.token, body: vehiculoBase,
    headers: { 'Idempotency-Key': `m3-vehiculo-${sesiones.chofer.usuario.id}` },
  });
  const primero = await pedir();
  const segundo = await pedir();
  assert.equal(primero.estado, 201);
  assert.equal(segundo.estado, 201);
  assert.equal(segundo.encabezados.get('idempotent-replayed'), 'true');
  assert.equal(primero.cuerpo.vehiculo.id, segundo.cuerpo.vehiculo.id);
  const lista = await peticion(app.baseUrl, '/conductores/me/vehiculos', { token: sesiones.chofer.token });
  assert.equal(lista.cuerpo.vehiculos.length, 1);
});

test('documentos distintos del mismo vehículo no comparten alcance de idempotencia', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const sesiones = await preparar(app);
  const vehiculoId = await crearBase(app, sesiones.chofer);
  const respuestas = [];
  for (const tipo of ['seguro', 'cedula']) {
    respuestas.push(await peticion(app.baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT', token: sesiones.chofer.token,
        headers: { 'Idempotency-Key': 'mismo-documento-entre-tipos' },
        body: fechaDocumento,
      }));
  }
  assert.equal(respuestas[0].estado, 200);
  assert.equal(respuestas[1].estado, 200);
  assert.equal(respuestas[0].cuerpo.documento.tipo, 'seguro');
  assert.equal(respuestas[1].cuerpo.documento.tipo, 'cedula');
  assert.notEqual(respuestas[0].cuerpo.documento.id, respuestas[1].cuerpo.documento.id);
});
