import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  ORIGEN, DESTINO, conductorListo, iniciarViaje, sesionAdministrador,
  sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const PUNTO_LEJANO = { latitud: -34.0, longitud: -58.0, direccion: 'Lejos' };
const OTRO_PUNTO_LEJANO = { latitud: -34.01, longitud: -58.01, direccion: 'Muy lejos' };

async function incorporar(app, viaje, pasajero, { origen = ORIGEN, destino = DESTINO, clave } = {}) {
  return peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST',
    token: pasajero.token,
    headers: clave ? { 'idempotency-key': clave } : {},
    body: { origen, destino },
  });
}

test('VC: cotiza, incorpora y lista acompañantes; historial y viaje activo los incluyen',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, viaje } = await viajeAsignado(app);
    assert.equal(viaje.capacidadPasajeros, 4);

    const acompanante = await sesionPasajero(app);
    const cotizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros/cotizacion`, {
      method: 'POST', token: acompanante.token, body: { origen: ORIGEN, destino: DESTINO },
    });
    assert.equal(cotizacion.estado, 200, JSON.stringify(cotizacion.cuerpo));
    assert.equal(cotizacion.cuerpo.cotizacion.cantidadPasajeros, 2);
    assert.equal(cotizacion.cuerpo.cotizacion.lugaresDisponibles, 2);
    assert.equal(cotizacion.cuerpo.cotizacion.reglaReparto, 'partes_iguales');
    assert.equal(cotizacion.cuerpo.cotizacion.origen, 'tarifas-simulado');
    assert.ok(cotizacion.cuerpo.cotizacion.importe > 0);

    const clave = `vc-${randomUUID()}`;
    const incorporacion = await incorporar(app, viaje, acompanante, { clave });
    assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));
    assert.equal(incorporacion.cuerpo.pasajero.clienteUsuarioId, acompanante.usuario.id);
    assert.equal(incorporacion.cuerpo.pasajero.principal, false);
    assert.ok(incorporacion.cuerpo.pasajero.precio.importe > 0);

    // La misma clave no vuelve a incorporar ni a cobrar.
    const reintento = await incorporar(app, viaje, acompanante, { clave });
    assert.equal(reintento.estado, 201, JSON.stringify(reintento.cuerpo));
    assert.equal(reintento.encabezados.get('idempotent-replayed'), 'true');

    const listado = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros`, {
      token: cliente.token,
    });
    assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
    assert.equal(listado.cuerpo.capacidadPasajeros, 4);
    assert.equal(listado.cuerpo.pasajeros.length, 2);
    assert.equal(listado.cuerpo.pasajeros[0].principal, true);
    assert.equal(listado.cuerpo.pasajeros[1].clienteUsuarioId, acompanante.usuario.id);

    // El acompañante es parte del viaje: lo ve y lo encuentra como activo.
    const vista = await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
      token: acompanante.token,
    });
    assert.equal(vista.estado, 200, JSON.stringify(vista.cuerpo));

    const activo = await peticion(app.baseUrl, '/viajes/me/activo', {
      token: acompanante.token,
    });
    assert.equal(activo.estado, 200, JSON.stringify(activo.cuerpo));
    assert.equal(activo.cuerpo.viaje.id, viaje.id);

    const historial = await peticion(app.baseUrl, '/clientes/me/viajes', {
      token: acompanante.token,
    });
    assert.equal(historial.estado, 200, JSON.stringify(historial.cuerpo));
    assert.equal(historial.cuerpo.viajes.length, 1);
    assert.equal(historial.cuerpo.viajes[0].id, viaje.id);
  });

test('VC: rechaza rutas incompatibles, duplicados y viajes ya iniciados', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  const acompanante = await sesionPasajero(app);

  const incompatible = await incorporar(app, viaje, acompanante, {
    origen: PUNTO_LEJANO, destino: OTRO_PUNTO_LEJANO,
  });
  assert.equal(incompatible.estado, 409, JSON.stringify(incompatible.cuerpo));

  const propio = await incorporar(app, viaje, cliente);
  assert.equal(propio.estado, 409, JSON.stringify(propio.cuerpo));
  assert.equal(propio.cuerpo.error.codigo, 'YA_ES_PASAJERO');

  const primera = await incorporar(app, viaje, acompanante);
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));

  const duplicada = await incorporar(app, viaje, acompanante);
  assert.equal(duplicada.estado, 409, JSON.stringify(duplicada.cuerpo));
  assert.equal(duplicada.cuerpo.error.codigo, 'YA_ES_PASAJERO');

  await iniciarViaje(app, { cliente, conductor, viaje });
  const tardia = await incorporar(app, viaje, await sesionPasajero(app));
  assert.equal(tardia.estado, 409, JSON.stringify(tardia.cuerpo));
  assert.equal(tardia.cuerpo.error.codigo, 'INCORPORACION_NO_PERMITIDA');
});

test('Q-4 en memoria: dos acompañantes simultáneos no ocupan el mismo último lugar',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const admin = await sesionAdministrador(app);
    const chofer = await conductorListo(app, admin.token, ORIGEN, { capacidadPasajeros: 2 });
    const { viaje } = await viajeAsignado(app, { admin, chofer });
    assert.equal(viaje.capacidadPasajeros, 2);

    const [primero, segundo] = await Promise.all([sesionPasajero(app), sesionPasajero(app)]);
    const respuestas = await Promise.all([
      incorporar(app, viaje, primero),
      incorporar(app, viaje, segundo),
    ]);

    const estados = respuestas.map((respuesta) => respuesta.estado).sort();
    assert.deepEqual(estados, [201, 409]);
    const rechazada = respuestas.find((respuesta) => respuesta.estado === 409);
    assert.equal(rechazada.cuerpo.error.codigo, 'VIAJE_SIN_CAPACIDAD');

    const listado = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros`, {
      token: admin.token,
    });
    // El operador también es parte autorizada.
    assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
    assert.equal(listado.cuerpo.pasajeros.length, 2);
  });

test('VC: el acompañante puede calificar al conductor al finalizar el viaje', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  const acompanante = await sesionPasajero(app);
  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT', token: acompanante.token, body: { telefono: '+54 11 5555-7777' },
  });

  const incorporacion = await incorporar(app, viaje, acompanante);
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));

  await iniciarViaje(app, { cliente, conductor, viaje });
  const fin = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token, body: { distanciaMetros: 1_900 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

  const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST', token: acompanante.token,
    body: { viajeId: viaje.id, puntaje: 5, comentario: 'Viaje compartido correcto' },
  });
  assert.equal(calificacion.estado, 201, JSON.stringify(calificacion.cuerpo));
});

test('VC: al cerrar el viaje el acompañante queda libre para otro viaje', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await viajeAsignado(app);
  const acompanante = await sesionPasajero(app);
  const incorporacion = await incorporar(app, primero.viaje, acompanante);
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));

  await iniciarViaje(app, primero);
  const fin = await peticion(app.baseUrl, `/viajes/${primero.viaje.id}/finalizacion`, {
    method: 'POST', token: primero.conductor.token, body: { distanciaMetros: 1_200 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

  const historial = await peticion(app.baseUrl, '/clientes/me/viajes', {
    token: acompanante.token,
  });
  assert.equal(historial.estado, 200, JSON.stringify(historial.cuerpo));
  assert.equal(historial.cuerpo.viajes.length, 1);
  assert.equal(historial.cuerpo.viajes[0].id, primero.viaje.id);

  const segundo = await viajeAsignado(app);
  const otraVez = await incorporar(app, segundo.viaje, acompanante);
  assert.equal(otraVez.estado, 201, JSON.stringify(otraVez.cuerpo));
});

test('VC: rechaza a un cliente que ya tiene otro viaje activo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await viajeAsignado(app);
  const segundo = await viajeAsignado(app);

  const incorporacion = await incorporar(app, segundo.viaje, primero.cliente);
  assert.equal(incorporacion.estado, 409, JSON.stringify(incorporacion.cuerpo));
  assert.equal(incorporacion.cuerpo.error.codigo, 'CLIENTE_CON_VIAJE_ACTIVO');
});
