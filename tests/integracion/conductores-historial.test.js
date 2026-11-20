import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { crearAppDePrueba, peticion, registrarYEntrar } from '../ayudas/app.js';
import {
  conductorListo, iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero,
  viajeAsignado,
} from '../ayudas/viajes.js';

let app;
let administrador;
let chofer;
let otroChofer;
let viajes;

async function finalizarYVolverADisponible({ conductor, cliente, viaje }) {
  await iniciarViaje(app, { cliente, conductor, viaje });
  const fin = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST',
    token: conductor.token,
    body: { distanciaMetros: 2400, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

  const disponible = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT',
    token: conductor.token,
    body: { conectado: true, disponible: true, vehiculoId: conductor.vehiculoId },
  });
  assert.equal(disponible.estado, 200, JSON.stringify(disponible.cuerpo));
}

/**
 * El historial se arma con el flujo real de M5 + M6: un conductor no puede tener dos viajes
 * activos a la vez, así que cada viaje se finaliza y el conductor vuelve a anunciarse antes
 * del siguiente. La pequeña espera separa `creadoEn` para que el orden no dependa del azar
 * del reloj de milisegundos.
 */
before(async () => {
  app = await crearAppDePrueba();
  administrador = await sesionAdministrador(app);
  chofer = await conductorListo(app, administrador.token);

  viajes = [];
  for (let indice = 0; indice < 3; indice += 1) {
    if (indice > 0) await esperar(3);
    const abierto = await viajeAsignado(app, { admin: administrador, chofer });
    await finalizarYVolverADisponible(abierto);
    viajes.push(abierto);
  }

  otroChofer = await conductorListo(app, administrador.token);
  const ajeno = await viajeAsignado(app, { admin: administrador, chofer: otroChofer });
  await finalizarYVolverADisponible(ajeno);
  viajes.push(ajeno);
});

after(async () => {
  await app?.cerrar();
});

function listar(consulta = '', token = chofer.token) {
  return peticion(app.baseUrl, `/conductores/me/viajes${consulta}`, { token });
}

test('el chofer recibe sólo sus viajes, ordenados por creadoEn DESC', async () => {
  const respuesta = await listar('?limite=100');
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));

  const propios = viajes.slice(0, 3);
  assert.deepEqual(
    respuesta.cuerpo.viajes.map((viaje) => viaje.id),
    [...propios].reverse().map((abierto) => abierto.viaje.id),
  );
  assert.equal(
    respuesta.cuerpo.viajes.every((viaje) => viaje.conductorId === chofer.usuario.id),
    true,
  );
  assert.equal(
    respuesta.cuerpo.viajes.some((viaje) => viaje.id === viajes[3].viaje.id),
    false,
    'el viaje del otro conductor no debe aparecer',
  );
});

test('pagina con siguienteCursor y no incluye total', async () => {
  const primera = await listar('?limite=2');
  assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
  assert.deepEqual(Object.keys(primera.cuerpo).sort(), ['siguienteCursor', 'viajes']);
  assert.equal(primera.cuerpo.total, undefined);
  assert.equal(primera.cuerpo.viajes.length, 2);
  assert.equal(primera.cuerpo.siguienteCursor, '2');

  const segunda = await listar(`?limite=2&cursor=${primera.cuerpo.siguienteCursor}`);
  assert.equal(segunda.estado, 200, JSON.stringify(segunda.cuerpo));
  assert.deepEqual(Object.keys(segunda.cuerpo).sort(), ['siguienteCursor', 'viajes']);
  assert.equal(segunda.cuerpo.total, undefined);
  assert.equal(segunda.cuerpo.viajes.length, 1);
  assert.equal(segunda.cuerpo.siguienteCursor, null);

  assert.deepEqual(
    [...primera.cuerpo.viajes, ...segunda.cuerpo.viajes].map((viaje) => viaje.id),
    [...viajes.slice(0, 3)].reverse().map((abierto) => abierto.viaje.id),
  );

  const fueraDeRango = await listar('?cursor=100');
  assert.equal(fueraDeRango.estado, 200);
  assert.deepEqual(fueraDeRango.cuerpo, { viajes: [], siguienteCursor: null });
});

test('un chofer sin viajes recibe la forma vacía del contrato', async () => {
  const nuevo = await registrarYEntrar(app, {
    email: `chofer-sin-viajes-${randomUUID()}@test.local`, rol: 'chofer',
  });
  const perfil = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: nuevo.token, body: { telefono: '+54 11 1234-5678' },
  });
  assert.equal(perfil.estado, 200, JSON.stringify(perfil.cuerpo));

  const respuesta = await listar('', nuevo.token);
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.deepEqual(respuesta.cuerpo, { viajes: [], siguienteCursor: null });
});

test('rechaza la falta de sesión y los roles ajenos', async () => {
  const sinSesion = await peticion(app.baseUrl, '/conductores/me/viajes');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  const roles = [
    (await sesionPasajero(app)).token,
    (await sesionOperador(app)).token,
    administrador.token,
  ];
  for (const token of roles) {
    const rechazada = await listar('', token);
    assert.equal(rechazada.estado, 403);
    assert.equal(rechazada.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(rechazada.cuerpo.viajes, undefined);
  }
});

test('valida query desconocida, cursor y límite', async () => {
  const casos = [
    ['?desconocido=1', 'DATOS_INVALIDOS'],
    ['?cursor=no-es-un-numero', 'CURSOR_INVALIDO'],
    ['?cursor=-1', 'CURSOR_INVALIDO'],
    ['?limite=0', 'LIMITE_INVALIDO'],
    ['?limite=101', 'LIMITE_INVALIDO'],
  ];

  for (const [consulta, codigo] of casos) {
    const respuesta = await listar(consulta);
    assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.error.codigo, codigo, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.viajes, undefined, `consulta ${consulta}`);
  }
});

test('los ítems reutilizan la vista del historial y no exponen datos personales', async () => {
  const respuesta = await listar('?limite=100');
  assert.equal(respuesta.estado, 200);

  const item = respuesta.cuerpo.viajes[0];
  const primero = viajes.find((abierto) => abierto.viaje.id === item.id);
  const historialCliente = await peticion(app.baseUrl, '/clientes/me/viajes?limite=50', {
    token: primero.cliente.token,
  });
  assert.equal(historialCliente.estado, 200, JSON.stringify(historialCliente.cuerpo));
  const mismoViaje = historialCliente.cuerpo.viajes.find((viaje) => viaje.id === item.id);
  assert.ok(mismoViaje, 'el pasajero debe ver el mismo viaje en su historial');
  assert.deepEqual(
    Object.keys(item).sort(),
    Object.keys(mismoViaje).sort(),
    'M3 reutiliza la proyección de M6, no arma una segunda vista',
  );

  assert.deepEqual(Object.keys(item).sort(), [
    'capacidadPasajeros', 'conductorId', 'creadoEn', 'destino', 'estado', 'estimacion',
    'finalizadoEn', 'id', 'origen', 'recorrido', 'usuarioId',
  ]);
  assert.equal(item.estado, 'finalizado');
  assert.equal(item.conductorId, chofer.usuario.id);
  assert.equal(item.usuarioId, primero.cliente.usuario.id);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'codigoHash', 'codigo_hash', 'hashContrasena', 'contrasena', 'refresh',
    'access', 'sesion', '@test.local', 'Persona de prueba', 'telefono', '+54',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
