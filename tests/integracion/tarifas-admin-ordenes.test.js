import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const CAMPOS_ORDEN = [
  'actualizadoEn', 'capturadoEn', 'comision', 'conductorUsuarioId', 'creadoEn', 'estado',
  'id', 'importe', 'metodoPagoId', 'moneda', 'motivoEstado', 'neto', 'reglaReparto',
  'reintegrado', 'reservaId', 'tipo', 'usuarioId', 'viajeId',
];

async function registrarMetodo(app, token, tokenPago = 'tok_visa_4242') {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body: { token: tokenPago },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.metodo;
}

async function finalizarViaje(app, { cliente, conductor, viaje }) {
  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST',
    token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
}

function ordenesDelViaje(app, token, viajeId) {
  return peticion(app.baseUrl, `/tarifas/viajes/${viajeId}`, { token });
}

async function listar(app, token, consulta = '') {
  return peticion(app.baseUrl, `/admin/tarifas/ordenes${consulta}`, { token });
}

/**
 * Escenario del historial administrativo: un viaje finalizado con orden `viaje` cobrada y
 * una cancelación con cargo de la misma pasajera, que genera una orden `cancelacion` sin
 * conductor. La gracia de cancelación en cero hace determinista el cargo.
 */
async function escenario(app) {
  const primero = await viajeAsignado(app);
  await registrarMetodo(app, primero.cliente.token);
  await finalizarViaje(app, primero);

  const ordenesPrimero = await ordenesDelViaje(app, primero.cliente.token, primero.viaje.id);
  assert.equal(ordenesPrimero.estado, 200, JSON.stringify(ordenesPrimero.cuerpo));
  const ordenViaje = ordenesPrimero.cuerpo.ordenes[0];
  assert.equal(ordenViaje.estado, 'capturada');

  const segundo = await viajeAsignado(app, { pasajero: primero.cliente });
  const cancelacion = await peticion(
    app.baseUrl,
    `/viajes/${segundo.viaje.id}/cancelacion-cliente`,
    {
      method: 'POST',
      token: segundo.cliente.token,
      body: { motivo: 'Cancelación con cargo para el historial.' },
    },
  );
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));
  assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.aplica, true);
  const ordenCancelacionId = cancelacion.cuerpo.viaje.cargoCancelacion.ordenId;
  assert.ok(ordenCancelacionId);

  return {
    ...primero,
    ordenViaje,
    viajeCancelado: segundo.viaje,
    segundoConductor: segundo.conductor,
    ordenCancelacionId,
  };
}

test('GET /admin/tarifas/ordenes lista todas las órdenes con filtros y paginación', async (t) => {
  const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '0' });
  t.after(() => app.cerrar());

  const { cliente, administrador, ordenViaje, viajeCancelado, ordenCancelacionId } =
    await escenario(app);

  const todas = await listar(app, administrador.token);
  assert.equal(todas.estado, 200, JSON.stringify(todas.cuerpo));
  assert.deepEqual(Object.keys(todas.cuerpo).sort(), ['ordenes', 'siguienteCursor', 'total']);
  assert.equal(todas.cuerpo.total, 2);
  assert.equal(todas.cuerpo.siguienteCursor, null);
  assert.equal(todas.cuerpo.ordenes.length, 2);
  for (const orden of todas.cuerpo.ordenes) {
    assert.deepEqual(Object.keys(orden).sort(), CAMPOS_ORDEN);
    assert.equal(orden.usuarioId, cliente.usuario.id);
  }

  const porEstado = await listar(app, administrador.token, '?estado=capturada');
  assert.equal(porEstado.estado, 200, JSON.stringify(porEstado.cuerpo));
  assert.equal(porEstado.cuerpo.total, 2);
  assert.ok(porEstado.cuerpo.ordenes.every((orden) => orden.estado === 'capturada'));

  const pendientes = await listar(app, administrador.token, '?estado=pendiente');
  assert.equal(pendientes.estado, 200);
  assert.deepEqual(pendientes.cuerpo, { ordenes: [], siguienteCursor: null, total: 0 });

  const deViaje = await listar(app, administrador.token, '?tipo=viaje');
  assert.equal(deViaje.estado, 200);
  assert.equal(deViaje.cuerpo.total, 1);
  assert.equal(deViaje.cuerpo.ordenes[0].id, ordenViaje.id);
  assert.equal(deViaje.cuerpo.ordenes[0].tipo, 'viaje');
  assert.ok(deViaje.cuerpo.ordenes[0].conductorUsuarioId);

  const deCancelacion = await listar(app, administrador.token, '?tipo=cancelacion');
  assert.equal(deCancelacion.estado, 200);
  assert.equal(deCancelacion.cuerpo.total, 1);
  assert.equal(deCancelacion.cuerpo.ordenes[0].id, ordenCancelacionId);
  assert.equal(deCancelacion.cuerpo.ordenes[0].tipo, 'cancelacion');
  assert.equal(deCancelacion.cuerpo.ordenes[0].conductorUsuarioId, null);

  const porUsuario = await listar(
    app,
    administrador.token,
    `?usuarioId=${cliente.usuario.id}`,
  );
  assert.equal(porUsuario.estado, 200);
  assert.equal(porUsuario.cuerpo.total, 2);

  const usuarioSinOrdenes = await listar(
    app,
    administrador.token,
    `?usuarioId=${randomUUID()}`,
  );
  assert.equal(usuarioSinOrdenes.estado, 200);
  assert.deepEqual(usuarioSinOrdenes.cuerpo, { ordenes: [], siguienteCursor: null, total: 0 });

  const porViaje = await listar(app, administrador.token, `?viajeId=${ordenViaje.viajeId}`);
  assert.equal(porViaje.estado, 200);
  assert.equal(porViaje.cuerpo.total, 1);
  assert.equal(porViaje.cuerpo.ordenes[0].id, ordenViaje.id);

  const cancelacionPorViaje = await listar(
    app,
    administrador.token,
    `?viajeId=${viajeCancelado.id}`,
  );
  assert.equal(cancelacionPorViaje.estado, 200);
  assert.equal(cancelacionPorViaje.cuerpo.total, 1);
  assert.equal(cancelacionPorViaje.cuerpo.ordenes[0].id, ordenCancelacionId);

  // Ventana inclusiva en UTC: un rango amplio incluye todo; uno anterior, nada.
  assert.equal(
    (await listar(app, administrador.token, '?desde=2020-01-01&hasta=2099-12-31'))
      .cuerpo.total,
    2,
  );
  assert.deepEqual(
    (await listar(app, administrador.token, '?hasta=2020-01-01')).cuerpo,
    { ordenes: [], siguienteCursor: null, total: 0 },
  );
  assert.deepEqual(
    (await listar(app, administrador.token, '?desde=2099-01-01')).cuerpo,
    { ordenes: [], siguienteCursor: null, total: 0 },
  );

  // Paginación por desplazamiento: dos páginas de una, total siempre dos.
  const primeraPagina = await listar(app, administrador.token, '?limite=1');
  assert.equal(primeraPagina.estado, 200);
  assert.equal(primeraPagina.cuerpo.total, 2);
  assert.equal(primeraPagina.cuerpo.ordenes.length, 1);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '1');

  const segundaPagina = await listar(app, administrador.token, '?limite=1&cursor=1');
  assert.equal(segundaPagina.estado, 200);
  assert.equal(segundaPagina.cuerpo.total, 2);
  assert.equal(segundaPagina.cuerpo.ordenes.length, 1);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);
  assert.notEqual(
    segundaPagina.cuerpo.ordenes[0].id,
    primeraPagina.cuerpo.ordenes[0].id,
  );
  assert.deepEqual(
    [primeraPagina.cuerpo.ordenes[0].id, segundaPagina.cuerpo.ordenes[0].id].sort(),
    [ordenViaje.id, ordenCancelacionId].sort(),
  );

  // La consulta no publica `detalle`, tokens ni datos internos del actor.
  const serializado = JSON.stringify(todas.cuerpo);
  for (const prohibido of [
    'detalle', 'actorUsuarioId', 'tok_visa_4242', 'sim-visa-4242', '4111111111111111',
    'hashContrasena', 'contrasena',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('el historial administrativo admite operadores y rechaza a los demás roles', async (t) => {
  const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '0' });
  t.after(() => app.cerrar());

  const { cliente, administrador, conductor } = await escenario(app);

  for (const [actor, nombre] of [[cliente, 'pasajero'], [conductor, 'chofer']]) {
    const denegado = await listar(app, actor.token);
    assert.equal(denegado.estado, 403, nombre);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(denegado.cuerpo.ordenes, undefined, nombre);
  }

  const operador = await sesionOperador(app);
  const delOperador = await listar(app, operador.token);
  assert.equal(delOperador.estado, 200, JSON.stringify(delOperador.cuerpo));
  assert.equal(delOperador.cuerpo.total, 2);

  const delAdministrador = await listar(app, administrador.token);
  assert.equal(delAdministrador.estado, 200);
  assert.deepEqual(delAdministrador.cuerpo, delOperador.cuerpo);
});

test('el historial administrativo valida filtros y rechaza campos desconocidos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const administrador = await sesionAdministrador(app);
  const invalidos = [
    ['estado desconocido', '?estado=inventado'],
    ['tipo desconocido', '?tipo=reserva'],
    ['usuario no UUID', '?usuarioId=no-es-uuid'],
    ['viaje no UUID', '?viajeId=1'],
    ['desde mal formada', '?desde=2026-13-01'],
    ['fecha inexistente', '?desde=2026-02-30'],
    ['hasta mal formada', '?hasta=21-11-2026'],
    ['límite cero', '?limite=0'],
    ['límite excesivo', '?limite=101'],
    ['límite no numérico', '?limite=abc'],
    ['cursor con letras', '?cursor=abc'],
    ['campo desconocido', '?otro=1'],
    ['inyección en usuario', `?usuarioId=${encodeURIComponent("' OR 1=1 --")}`],
    ['inyección en estado', `?estado=${encodeURIComponent('capturada;DROP TABLE tarifas.ordenes')}`],
  ];

  for (const [nombre, consulta] of invalidos) {
    const respuesta = await listar(app, administrador.token, consulta);
    assert.equal(respuesta.estado, 400, nombre);
    assert.ok(
      ['DATOS_INVALIDOS', 'LIMITE_INVALIDO', 'CURSOR_INVALIDO'].includes(
        respuesta.cuerpo.error.codigo,
      ),
      `${nombre}: ${respuesta.cuerpo.error.codigo}`,
    );
    assert.equal(respuesta.cuerpo.ordenes, undefined, nombre);
    assert.equal(respuesta.cuerpo.total, undefined, nombre);
  }
});

test('un pasajero sin órdenes no puede usar el listado para descubrirlas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const pasajero = await sesionPasajero(app);
  const respuesta = await peticion(app.baseUrl, '/admin/tarifas/ordenes', {
    token: pasajero.token,
  });
  assert.equal(respuesta.estado, 403);
  assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  assert.equal(respuesta.cuerpo.ordenes, undefined);
});
