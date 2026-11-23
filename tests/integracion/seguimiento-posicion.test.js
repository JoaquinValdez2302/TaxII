import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as esperar } from 'node:timers/promises';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, leerEventos, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

/**
 * Seguimiento en vivo de la posición del conductor por SSE (ADR 8, decisión 5).
 *
 * Lo que se fija acá es la semántica completa, que es lo que el enunciado pide documentar:
 * la posición llega en vivo al pasajero de ese viaje, llega sin `id` para no contaminar el
 * `Last-Event-ID`, no se reproduce al reconectar, se recupera por el `snapshot`, y deja de
 * llegar cuando el viaje se cierra.
 */

const OTRA_POSICION = { latitud: -34.6000, longitud: -58.3700, exactitudMetros: 7, rumbo: 45 };

/** Espera a que la suscripción SSE esté registrada en el bus antes de mover al conductor. */
async function esperarSuscriptor(app, viajeId) {
  for (let intento = 0; intento < 100; intento += 1) {
    if (app.busEventosViajes.cantidadDeSuscriptores(viajeId) > 0) return;
    await esperar(20);
  }
  assert.fail('la suscripción SSE no quedó registrada en el bus');
}

async function reportar(app, conductor, posicion = OTRA_POSICION) {
  const respuesta = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: conductor.token, body: posicion,
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.posicion;
}

test('el pasajero recibe la posición del conductor en vivo, y sin id', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);

  const flujo = leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token, esperados: 2,
  });
  await esperarSuscriptor(app, viaje.id);
  const reportada = await reportar(app, conductor);

  const { eventos } = await flujo;
  assert.equal(eventos[0].tipo, 'snapshot');

  const posicion = eventos.find((evento) => evento.tipo === 'conductor_posicion');
  assert.ok(posicion, `no llegó la posición: ${JSON.stringify(eventos.map((e) => e.tipo))}`);
  assert.equal(posicion.datos.viajeId, viaje.id);
  assert.equal(posicion.datos.conductorUsuarioId, viaje.conductorUsuarioId);
  assert.equal(posicion.datos.posicion.latitud, reportada.latitud);
  assert.equal(posicion.datos.posicion.longitud, reportada.longitud);

  // La decisión central: una posición no es una transición. Si llevara `id`, el navegador lo
  // guardaría como Last-Event-ID y al reconectar pediría desde un número que no corresponde
  // al historial de transiciones.
  assert.equal(
    posicion.id, null,
    'el evento de posición no debe llevar id: no entra en el Last-Event-ID',
  );
});

test('el snapshot trae la posición vigente: es así como se recupera al reconectar', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  const reportada = await reportar(app, conductor);

  const primera = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token, esperados: 1,
  });
  const snapshot = primera.eventos[0];
  assert.equal(snapshot.tipo, 'snapshot');
  assert.equal(snapshot.datos.id, viaje.id);
  assert.ok(snapshot.datos.posicionConductor, 'el snapshot debe traer la posición del conductor');
  assert.equal(snapshot.datos.posicionConductor.latitud, reportada.latitud);

  // El conductor se mueve mientras el cliente está desconectado. Al reconectar con
  // Last-Event-ID no recibe un historial de posiciones: recibe la última en el snapshot, que
  // es la única que sirve para dibujarlo en el mapa.
  const movida = await reportar(app, conductor, {
    latitud: -34.5950, longitud: -58.3650, exactitudMetros: 4,
  });

  const segunda = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token, esperados: 1, lastEventId: 1,
  });
  const resnapshot = segunda.eventos[0];
  assert.equal(resnapshot.tipo, 'snapshot');
  assert.equal(resnapshot.datos.posicionConductor.latitud, movida.latitud);
  assert.equal(resnapshot.datos.posicionConductor.longitud, movida.longitud);
});

test('un tercero no recibe la posición porque no puede suscribirse al viaje', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { viaje } = await viajeAsignado(app);
  const intruso = await sesionPasajero(app);

  const respuesta = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: intruso.token, esperados: 1,
  });
  assert.ok(
    [403, 404].includes(respuesta.estado),
    `un ajeno al viaje no puede suscribirse, se obtuvo ${respuesta.estado}`,
  );
  assert.equal(respuesta.eventos.length, 0);

  // Y la ruta pública de ubicación sigue cerrada para él: la posición del conductor se
  // obtiene por el SSE del viaje propio, nunca consultando a un conductor cualquiera.
  const directa = await peticion(
    app.baseUrl, `/ubicaciones/conductores/${viaje.conductorUsuarioId}`, { token: intruso.token },
  );
  assert.equal(directa.estado, 403);
});

test('al cerrarse el viaje la posición deja de informarse', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await reportar(app, conductor);
  await iniciarViaje(app, { cliente, conductor, viaje });

  const fin = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token, body: { distanciaMetros: 2000, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

  // Un viaje terminado ya no es asunto de seguimiento: dónde está el conductor ahora no le
  // corresponde a un pasajero que bajó del auto.
  const { eventos } = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token, esperados: 1,
  });
  assert.equal(eventos[0].tipo, 'snapshot');
  assert.equal(eventos[0].datos.estado, 'finalizado');
  assert.equal(
    eventos[0].datos.posicionConductor, null,
    'de un viaje cerrado no se informa la posición del conductor',
  );
});
