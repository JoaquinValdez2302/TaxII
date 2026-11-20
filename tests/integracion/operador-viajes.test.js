import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  DESTINO, ORIGEN, iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero,
  viajeAsignado,
} from '../ayudas/viajes.js';

let app;
let administrador;
let operador;
let viajes;

/**
 * Un panel realista necesita estados reales: los viajes se abren con el flujo de M5 + M6 y se
 * cierran con los endpoints de M6, no insertando filas en el repositorio en memoria.
 */
before(async () => {
  app = await crearAppDePrueba();
  administrador = await sesionAdministrador(app);
  operador = await sesionOperador(app);

  const asignado = await viajeAsignado(app, { admin: administrador });

  const enCurso = await viajeAsignado(app, { admin: administrador });
  await iniciarViaje(app, {
    cliente: enCurso.cliente,
    conductor: enCurso.conductor,
    viaje: enCurso.viaje,
  });

  const finalizado = await viajeAsignado(app, { admin: administrador });
  await iniciarViaje(app, {
    cliente: finalizado.cliente,
    conductor: finalizado.conductor,
    viaje: finalizado.viaje,
  });
  const finalizacion = await peticion(
    app.baseUrl,
    `/viajes/${finalizado.viaje.id}/finalizacion`,
    {
      method: 'POST',
      token: finalizado.conductor.token,
      body: { distanciaMetros: 2400, duracionSegundos: 600 },
    },
  );
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));

  const cancelado = await viajeAsignado(app, { admin: administrador });
  const cancelacion = await peticion(
    app.baseUrl,
    `/viajes/${cancelado.viaje.id}/cancelacion-operador`,
    {
      method: 'POST',
      token: operador.token,
      body: { motivo: 'Cancelado desde el panel de operación' },
    },
  );
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));

  const acompanante = await sesionPasajero(app);
  const incorporacion = await peticion(
    app.baseUrl,
    `/viajes/${asignado.viaje.id}/pasajeros`,
    {
      method: 'POST',
      token: acompanante.token,
      body: { origen: ORIGEN, destino: DESTINO },
    },
  );
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));

  viajes = { asignado, enCurso, finalizado, cancelado, acompanante };
});

after(async () => {
  await app?.cerrar();
});

async function listar(ruta, token = operador.token) {
  return peticion(app.baseUrl, `/operador/viajes${ruta}`, { token });
}

test('operador y administrador reciben el listado; el pasajero y el chofer no', async () => {
  const sinSesion = await peticion(app.baseUrl, '/operador/viajes');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const sesion of [viajes.asignado.cliente, viajes.enCurso.conductor]) {
    const rechazada = await peticion(app.baseUrl, '/operador/viajes', { token: sesion.token });
    assert.equal(rechazada.estado, 403);
    assert.equal(rechazada.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(rechazada.cuerpo.viajes, undefined);
  }

  for (const sesion of [operador, administrador]) {
    const permitida = await listar('?estado=todos', sesion.token);
    assert.equal(permitida.estado, 200, JSON.stringify(permitida.cuerpo));
    assert.equal(permitida.cuerpo.total, 4);
    assert.equal(permitida.cuerpo.viajes.length, 4);
  }
});

test('por defecto muestra sólo los viajes activos y excluye los cerrados', async () => {
  const activos = await listar('');
  assert.equal(activos.estado, 200, JSON.stringify(activos.cuerpo));
  assert.equal(activos.cuerpo.total, 2);
  assert.deepEqual(
    activos.cuerpo.viajes.map((viaje) => viaje.id).sort(),
    [viajes.asignado.viaje.id, viajes.enCurso.viaje.id].sort(),
  );
  assert.equal(activos.cuerpo.viajes.some((viaje) => viaje.id === viajes.finalizado.viaje.id), false);
  assert.equal(activos.cuerpo.viajes.some((viaje) => viaje.id === viajes.cancelado.viaje.id), false);
});

test('filtra por estado, conductor y cliente principal o acompañante', async () => {
  const finalizados = await listar('?estado=finalizado');
  assert.equal(finalizados.estado, 200);
  assert.equal(finalizados.cuerpo.total, 1);
  assert.equal(finalizados.cuerpo.viajes[0].id, viajes.finalizado.viaje.id);
  assert.equal(finalizados.cuerpo.viajes[0].estado, 'finalizado');

  const cancelados = await listar('?estado=cancelado');
  assert.equal(cancelados.cuerpo.total, 1);
  assert.equal(cancelados.cuerpo.viajes[0].id, viajes.cancelado.viaje.id);

  const porConductor = await listar(
    `?estado=todos&conductorUsuarioId=${viajes.enCurso.conductor.usuario.id}`,
  );
  assert.equal(porConductor.estado, 200);
  assert.equal(porConductor.cuerpo.total, 1);
  assert.equal(porConductor.cuerpo.viajes[0].id, viajes.enCurso.viaje.id);

  const porPrincipal = await listar(
    `?estado=todos&clienteUsuarioId=${viajes.finalizado.cliente.usuario.id}`,
  );
  assert.equal(porPrincipal.cuerpo.total, 1);
  assert.equal(porPrincipal.cuerpo.viajes[0].id, viajes.finalizado.viaje.id);

  const porAcompanante = await listar(
    `?estado=todos&clienteUsuarioId=${viajes.acompanante.usuario.id}`,
  );
  assert.equal(porAcompanante.cuerpo.total, 1);
  assert.equal(porAcompanante.cuerpo.viajes[0].id, viajes.asignado.viaje.id);
});

test('pagina con siguienteCursor y conserva el total fuera de la página', async () => {
  const vistos = [];
  let cursor = null;
  let pagina = 0;
  const cursores = [];

  do {
    const consulta = `?estado=todos&limite=1${cursor ? `&cursor=${cursor}` : ''}`;
    const respuesta = await listar(consulta);
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
    assert.equal(respuesta.cuerpo.total, 4);
    assert.equal(respuesta.cuerpo.viajes.length, 1);
    vistos.push(respuesta.cuerpo.viajes[0].id);
    cursores.push(respuesta.cuerpo.siguienteCursor);
    cursor = respuesta.cuerpo.siguienteCursor;
    pagina += 1;
  } while (cursor && pagina < 10);

  assert.equal(pagina, 4);
  assert.deepEqual(cursores, ['1', '2', '3', null]);
  assert.equal(new Set(vistos).size, 4);

  const fueraDeRango = await listar('?estado=todos&cursor=100');
  assert.equal(fueraDeRango.estado, 200);
  assert.deepEqual(fueraDeRango.cuerpo.viajes, []);
  assert.equal(fueraDeRango.cuerpo.total, 4);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);
});

test('un listado sin coincidencias conserva la forma del contrato', async () => {
  const vacio = await listar(`?conductorUsuarioId=${randomUUID()}`);
  assert.equal(vacio.estado, 200);
  assert.deepEqual(vacio.cuerpo, { viajes: [], siguienteCursor: null, total: 0 });
});

test('valida query desconocida, UUID, enum, cursor y límite', async () => {
  const casos = [
    ['?desconocido=1', 'DATOS_INVALIDOS'],
    ['?conductorUsuarioId=no-es-un-uuid', 'DATOS_INVALIDOS'],
    ['?clienteUsuarioId=123', 'DATOS_INVALIDOS'],
    ['?estado=volando', 'DATOS_INVALIDOS'],
    ['?cursor=no-es-un-numero', 'CURSOR_INVALIDO'],
    ['?cursor=-1', 'CURSOR_INVALIDO'],
    ['?limite=101', 'LIMITE_INVALIDO'],
    ['?limite=0', 'LIMITE_INVALIDO'],
  ];

  for (const [consulta, codigo] of casos) {
    const respuesta = await listar(consulta);
    assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.error.codigo, codigo, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.viajes, undefined, `consulta ${consulta}`);
  }
});

test('los ítems reutilizan la vista pública del viaje y no filtran datos personales', async () => {
  const listado = await listar('?estado=todos');
  assert.equal(listado.estado, 200);

  const detalle = await peticion(app.baseUrl, `/viajes/${listado.cuerpo.viajes[0].id}`, {
    token: operador.token,
  });
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
  assert.deepEqual(
    Object.keys(listado.cuerpo.viajes[0]).sort(),
    Object.keys(detalle.cuerpo.viaje).sort(),
  );

  const serializado = JSON.stringify(listado.cuerpo);
  for (const prohibido of [
    'codigoHash', 'codigo_hash', 'hashContrasena', 'contrasena', 'refresh',
    'acceso', 'sesion', '@test.local', '@taxii.test', 'Persona de prueba',
    'telefono', '+54',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
