import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  DESTINO, ORIGEN, conductorListo, iniciarViaje, sesionAdministrador, sesionOperador,
  sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const limpiar = (texto) => JSON.stringify(texto);

async function solicitar(app, token, cuerpo = {}) {
  const respuesta = await peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1, ...cuerpo },
  });
  assert.equal(respuesta.estado, 201, limpiar(respuesta.cuerpo));
  return respuesta.cuerpo.solicitud;
}

async function cancelar(app, id, token) {
  const respuesta = await peticion(app.baseUrl, `/despacho/solicitudes/${id}/cancelacion`, {
    method: 'POST', token, body: { motivo: 'Cancelada desde la prueba de operación' },
  });
  assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));
  return respuesta.cuerpo.solicitud;
}

async function finalizar(app, { cliente, conductor, viaje }) {
  const inicio = await iniciarViaje(app, { cliente, conductor, viaje });
  const fin = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2400, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, limpiar(fin.cuerpo));
  return inicio;
}

/**
 * El listado se arma con estados reales: las solicitudes nacen con el flujo de M5 y las
 * terminales se cierran con M6 o con la cancelación de M5, no sembrando filas.
 */
let app;
let administrador;
let operador;
let solicitudes;

before(async () => {
  app = await crearAppDePrueba();
  administrador = await sesionAdministrador(app);
  operador = await sesionOperador(app);

  // Antes de habilitar conductores: nace `buscando` sin ofertas.
  const buscando = await sesionPasajero(app);
  const solicitudBuscando = await solicitar(app, buscando.token);

  const asignada = await viajeAsignado(app, { admin: administrador });

  const completada = await viajeAsignado(app, { admin: administrador });
  await finalizar(app, completada);
  const cierre = await peticion(
    app.baseUrl,
    `/despacho/solicitudes/${completada.solicitudId}`,
    { token: operador.token },
  );
  assert.equal(cierre.estado, 200, limpiar(cierre.cuerpo));
  assert.equal(cierre.cuerpo.solicitud.estado, 'completada');

  const cancelada = await sesionPasajero(app);
  const solicitudCancelada = await solicitar(app, cancelada.token);
  await cancelar(app, solicitudCancelada.id, cancelada.token);

  solicitudes = {
    buscando: { cliente: buscando, solicitud: solicitudBuscando },
    asignada,
    completada,
    cancelada: { cliente: cancelada, solicitud: solicitudCancelada },
  };
});

after(async () => {
  await app?.cerrar();
});

async function listar(ruta, token = operador.token) {
  return peticion(app.baseUrl, `/operador/solicitudes${ruta}`, { token });
}

function ordenEsperado(items) {
  return [...items].sort((a, b) => {
    const porFecha = new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime();
    if (porFecha !== 0) return porFecha;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
}

test('operador y administrador reciben el listado; sin sesión o con otros roles no',
  async () => {
    const sinSesion = await peticion(app.baseUrl, '/operador/solicitudes');
    assert.equal(sinSesion.estado, 401);
    assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

    for (const sesion of [solicitudes.buscando.cliente, solicitudes.asignada.conductor]) {
      const rechazada = await peticion(app.baseUrl, '/operador/solicitudes', {
        token: sesion.token,
      });
      assert.equal(rechazada.estado, 403);
      assert.equal(rechazada.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(rechazada.cuerpo.solicitudes, undefined);
    }

    for (const sesion of [operador, administrador]) {
      const permitida = await listar('?estado=todas', sesion.token);
      assert.equal(permitida.estado, 200, limpiar(permitida.cuerpo));
      assert.equal(permitida.cuerpo.total, 4);
      assert.equal(permitida.cuerpo.solicitudes.length, 4);
    }
  });

test('por defecto muestra sólo las solicitudes en buscando', async () => {
  const respuesta = await listar('');
  assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 1);
  assert.deepEqual(
    respuesta.cuerpo.solicitudes.map((solicitud) => solicitud.id),
    [solicitudes.buscando.solicitud.id],
  );
  assert.equal(respuesta.cuerpo.solicitudes[0].estado, 'buscando');
});

test('filtra por estado, agrupa activas e incluye completada sólo en todas', async () => {
  const buscando = await listar('?estado=buscando');
  assert.equal(buscando.cuerpo.total, 1);
  assert.equal(buscando.cuerpo.solicitudes[0].id, solicitudes.buscando.solicitud.id);

  const asignada = await listar('?estado=asignada');
  assert.equal(asignada.cuerpo.total, 1);
  assert.equal(asignada.cuerpo.solicitudes[0].id, solicitudes.asignada.solicitudId);
  assert.equal(asignada.cuerpo.solicitudes[0].estado, 'asignada');
  assert.equal(
    asignada.cuerpo.solicitudes[0].conductorUsuarioId,
    solicitudes.asignada.conductor.usuario.id,
  );

  const cancelada = await listar('?estado=cancelada');
  assert.equal(cancelada.cuerpo.total, 1);
  assert.equal(cancelada.cuerpo.solicitudes[0].id, solicitudes.cancelada.solicitud.id);

  const activas = await listar('?estado=activas');
  assert.equal(activas.cuerpo.total, 2);
  assert.deepEqual(
    activas.cuerpo.solicitudes.map((solicitud) => solicitud.id).sort(),
    [solicitudes.buscando.solicitud.id, solicitudes.asignada.solicitudId].sort(),
  );

  const todas = await listar('?estado=todas');
  assert.equal(todas.cuerpo.total, 4);
  const completada = todas.cuerpo.solicitudes
    .find((solicitud) => solicitud.id === solicitudes.completada.solicitudId);
  assert.ok(completada, 'todas debe incluir la solicitud completada');
  assert.equal(completada.estado, 'completada');

  const sinConductores = await listar('?estado=sin_conductores');
  assert.equal(sinConductores.cuerpo.total, 0);
  assert.deepEqual(sinConductores.cuerpo.solicitudes, []);
});

test('ordena por creadoEn ascendente con el id como desempate', async () => {
  const respuesta = await listar('?estado=todas&limite=100');
  assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));
  assert.deepEqual(
    respuesta.cuerpo.solicitudes.map((solicitud) => solicitud.id),
    ordenEsperado(respuesta.cuerpo.solicitudes).map((solicitud) => solicitud.id),
  );
  const fechas = respuesta.cuerpo.solicitudes.map((solicitud) => new Date(solicitud.creadoEn)
    .getTime());
  assert.deepEqual(fechas, [...fechas].sort((a, b) => a - b));
});

test('pagina con siguienteCursor, no repite filas y conserva el total', async () => {
  const vistos = [];
  const cursores = [];
  let cursor = null;
  let pagina = 0;

  do {
    const consulta = `?estado=todas&limite=1${cursor ? `&cursor=${cursor}` : ''}`;
    const respuesta = await listar(consulta);
    assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));
    assert.equal(respuesta.cuerpo.total, 4);
    assert.equal(respuesta.cuerpo.solicitudes.length, 1);
    vistos.push(respuesta.cuerpo.solicitudes[0].id);
    cursores.push(respuesta.cuerpo.siguienteCursor);
    cursor = respuesta.cuerpo.siguienteCursor;
    pagina += 1;
  } while (cursor && pagina < 10);

  assert.equal(pagina, 4);
  assert.deepEqual(cursores, ['1', '2', '3', null]);
  assert.equal(new Set(vistos).size, 4);

  const todas = await listar('?estado=todas&limite=100');
  assert.deepEqual(vistos, todas.cuerpo.solicitudes.map((solicitud) => solicitud.id));

  const fueraDeRango = await listar('?estado=todas&cursor=100');
  assert.equal(fueraDeRango.estado, 200);
  assert.deepEqual(fueraDeRango.cuerpo.solicitudes, []);
  assert.equal(fueraDeRango.cuerpo.total, 4);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);
});

test('filtra por el cliente principal de la solicitud', async () => {
  const porCompletada = await listar(
    `?estado=todas&clienteUsuarioId=${solicitudes.completada.cliente.usuario.id}`,
  );
  assert.equal(porCompletada.estado, 200, limpiar(porCompletada.cuerpo));
  assert.equal(porCompletada.cuerpo.total, 1);
  assert.equal(porCompletada.cuerpo.solicitudes[0].id, solicitudes.completada.solicitudId);
  assert.equal(
    porCompletada.cuerpo.solicitudes[0].clienteUsuarioId,
    solicitudes.completada.cliente.usuario.id,
  );

  const porBuscando = await listar(
    `?clienteUsuarioId=${solicitudes.buscando.cliente.usuario.id}`,
  );
  assert.equal(porBuscando.cuerpo.total, 1);
  assert.equal(porBuscando.cuerpo.solicitudes[0].id, solicitudes.buscando.solicitud.id);

  const sinCoincidencias = await listar(`?clienteUsuarioId=${randomUUID()}`);
  assert.deepEqual(sinCoincidencias.cuerpo, { solicitudes: [], siguienteCursor: null, total: 0 });
});

test('los ítems son la vista pública más los conteos y no filtran datos personales',
  async () => {
    const respuesta = await listar('?estado=todas');
    assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));

    const asignada = respuesta.cuerpo.solicitudes
      .find((solicitud) => solicitud.id === solicitudes.asignada.solicitudId);
    const detalle = await peticion(
      app.baseUrl,
      `/despacho/solicitudes/${asignada.id}`,
      { token: operador.token },
    );
    assert.equal(detalle.estado, 200, limpiar(detalle.cuerpo));
    assert.deepEqual(
      Object.keys(asignada).sort(),
      [...Object.keys(detalle.cuerpo.solicitud), 'ofertasEmitidas', 'ofertasVigentes'].sort(),
    );
    assert.equal(asignada.ofertasEmitidas, 1);
    assert.equal(asignada.ofertasVigentes, 0);

    const serializado = JSON.stringify(respuesta.cuerpo);
    for (const prohibido of [
      'hashContrasena', 'contrasena', 'refresh', 'token', '@test.local', '@taxii.test',
      'Persona de prueba', 'telefono', '+54',
    ]) {
      assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
    }
  });

test('valida query desconocida, UUID, enum, cursor y límite', async () => {
  const casos = [
    ['?desconocido=1', 'DATOS_INVALIDOS'],
    ['?estado=completada', 'DATOS_INVALIDOS'],
    ['?estado=volando', 'DATOS_INVALIDOS'],
    ['?clienteUsuarioId=no-es-un-uuid', 'DATOS_INVALIDOS'],
    ['?limite=2.5', 'DATOS_INVALIDOS'],
    ['?cursor=no-es-un-numero', 'CURSOR_INVALIDO'],
    ['?cursor=-1', 'CURSOR_INVALIDO'],
    ['?limite=0', 'LIMITE_INVALIDO'],
    ['?limite=101', 'LIMITE_INVALIDO'],
  ];

  for (const [consulta, codigo] of casos) {
    const respuesta = await listar(consulta);
    assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.error.codigo, codigo, `consulta ${consulta}`);
    assert.equal(respuesta.cuerpo.solicitudes, undefined, `consulta ${consulta}`);
  }
});

test('una búsqueda agotada aparece como sin_conductores', async (t) => {
  // Ventana mínima: la solicitud se crea sin conductores y la tarea de vencimientos la cierra.
  const relojRapido = await crearAppDePrueba({
    DESPACHO_OFERTA_TTL_MS: '1',
    DESPACHO_BUSQUEDA_MS: '2',
  });
  t.after(() => relojRapido.cerrar());

  const personal = await sesionOperador(relojRapido);
  const pasajero = await sesionPasajero(relojRapido);
  const solicitud = await solicitar(relojRapido, pasajero.token);

  await new Promise((resolve) => setTimeout(resolve, 20));
  const resumen = await relojRapido.casosDespacho.procesarVencimientos();
  assert.equal(resumen.busquedasCerradas, 1);

  const respuesta = await peticion(relojRapido.baseUrl,
    `/operador/solicitudes?estado=sin_conductores&clienteUsuarioId=${pasajero.usuario.id}`,
    { token: personal.token });
  assert.equal(respuesta.estado, 200, limpiar(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 1);
  assert.equal(respuesta.cuerpo.solicitudes[0].id, solicitud.id);
  assert.equal(respuesta.cuerpo.solicitudes[0].estado, 'sin_conductores');
});

test('distingue ofertas emitidas de ofertas vigentes', async (t) => {
  // TTL amplio: la oferta sigue vigente al consultar.
  const conOfertaVigente = await crearAppDePrueba({
    DESPACHO_OFERTA_TTL_MS: '5000',
    DESPACHO_BUSQUEDA_MS: '600000',
  });
  t.after(() => conOfertaVigente.cerrar());

  const adminVigente = await sesionAdministrador(conOfertaVigente);
  const operadorVigente = await sesionOperador(conOfertaVigente);
  await conductorListo(conOfertaVigente, adminVigente.token);
  const pasajeroVigente = await sesionPasajero(conOfertaVigente);
  const vigente = await solicitar(conOfertaVigente, pasajeroVigente.token);

  const conVigentes = await peticion(conOfertaVigente.baseUrl,
    `/operador/solicitudes?clienteUsuarioId=${pasajeroVigente.usuario.id}`,
    { token: operadorVigente.token });
  assert.equal(conVigentes.estado, 200, limpiar(conVigentes.cuerpo));
  assert.equal(conVigentes.cuerpo.total, 1);
  assert.equal(conVigentes.cuerpo.solicitudes[0].id, vigente.id);
  assert.equal(conVigentes.cuerpo.solicitudes[0].ofertasEmitidas, 1);
  assert.equal(conVigentes.cuerpo.solicitudes[0].ofertasVigentes, 1);
  assert.equal(conVigentes.cuerpo.solicitudes[0].conductorUsuarioId, null);

  // TTL mínimo: nadie corre la tarea de vencimientos, la oferta sigue `ofrecida` pero vencida.
  const conOfertaVencida = await crearAppDePrueba({
    DESPACHO_OFERTA_TTL_MS: '5',
    DESPACHO_BUSQUEDA_MS: '600000',
  });
  t.after(() => conOfertaVencida.cerrar());

  const adminVencida = await sesionAdministrador(conOfertaVencida);
  const operadorVencida = await sesionOperador(conOfertaVencida);
  await conductorListo(conOfertaVencida, adminVencida.token);
  const pasajeroVencida = await sesionPasajero(conOfertaVencida);
  const vencida = await solicitar(conOfertaVencida, pasajeroVencida.token);

  await new Promise((resolve) => setTimeout(resolve, 50));

  const sinVigentes = await peticion(conOfertaVencida.baseUrl,
    `/operador/solicitudes?clienteUsuarioId=${pasajeroVencida.usuario.id}`,
    { token: operadorVencida.token });
  assert.equal(sinVigentes.estado, 200, limpiar(sinVigentes.cuerpo));
  assert.equal(sinVigentes.cuerpo.total, 1);
  assert.equal(sinVigentes.cuerpo.solicitudes[0].id, vencida.id);
  assert.equal(sinVigentes.cuerpo.solicitudes[0].ofertasEmitidas, 1);
  assert.equal(sinVigentes.cuerpo.solicitudes[0].ofertasVigentes, 0);
});
