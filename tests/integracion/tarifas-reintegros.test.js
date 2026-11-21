import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, viajeAsignado,
} from '../ayudas/viajes.js';

const CAMPOS_ORDEN = [
  'actualizadoEn', 'capturadoEn', 'comision', 'conductorUsuarioId', 'creadoEn', 'estado',
  'id', 'importe', 'metodoPagoId', 'moneda', 'motivoEstado', 'neto', 'reglaReparto',
  'reintegrado', 'reservaId', 'tipo', 'usuarioId', 'viajeId',
];
const CAMPOS_OPERACION = [
  'estado', 'id', 'importe', 'moneda', 'ocurridoEn', 'ordenId', 'referencia', 'tipo',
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

/** Viaje finalizado con una orden capturada por el método simulado del pasajero. */
async function viajeCapturado(app, { conMetodo = true } = {}) {
  const datos = await viajeAsignado(app);
  if (conMetodo) await registrarMetodo(app, datos.cliente.token);
  await finalizarViaje(app, datos);

  const ordenes = await peticion(app.baseUrl, `/tarifas/viajes/${datos.viaje.id}`, {
    token: datos.cliente.token,
  });
  assert.equal(ordenes.estado, 200, JSON.stringify(ordenes.cuerpo));
  assert.equal(ordenes.cuerpo.ordenes.length, 1);
  return { ...datos, orden: ordenes.cuerpo.ordenes[0] };
}

function reintegrar(app, token, ordenId, body, { clave } = {}) {
  return peticion(app.baseUrl, `/admin/tarifas/ordenes/${ordenId}/reintegros`, {
    method: 'POST',
    token,
    body,
    headers: clave ? { 'idempotency-key': clave } : {},
  });
}

function detalleOrden(app, token, ordenId) {
  return peticion(app.baseUrl, `/tarifas/ordenes/${ordenId}`, { token });
}

test('el reintegro parcial acumula y el total deja la orden reintegrada_total', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  assert.equal(orden.estado, 'capturada');
  assert.equal(orden.reintegrado, 0);

  const parcial = await reintegrar(app, operador.token, orden.id, {
    importe: 10,
    motivo: 'Devolución parcial por demora.',
  });
  assert.equal(parcial.estado, 201, JSON.stringify(parcial.cuerpo));
  assert.deepEqual(Object.keys(parcial.cuerpo).sort(), ['operacion', 'orden']);
  assert.deepEqual(Object.keys(parcial.cuerpo.orden).sort(), CAMPOS_ORDEN);
  assert.deepEqual(Object.keys(parcial.cuerpo.operacion).sort(), CAMPOS_OPERACION);

  const ordenParcial = parcial.cuerpo.orden;
  assert.equal(ordenParcial.id, orden.id);
  assert.equal(ordenParcial.estado, 'reintegrada_parcial');
  assert.equal(ordenParcial.reintegrado, 10);
  assert.equal(ordenParcial.importe, orden.importe);

  const operacionParcial = parcial.cuerpo.operacion;
  assert.equal(operacionParcial.tipo, 'reintegro');
  assert.equal(operacionParcial.estado, 'reintegrada');
  assert.equal(operacionParcial.importe, 10);
  assert.match(operacionParcial.referencia, /^sim-ref-[0-9a-f-]{36}$/);
  assert.equal(operacionParcial.ordenId, orden.id);
  assert.equal(operacionParcial.datos, undefined);
  assert.equal(operacionParcial.actorUsuarioId, undefined);

  // El historial inmutable suma el reintegro a la autorización y la captura.
  const detalle = await detalleOrden(app, cliente.token, orden.id);
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
  assert.deepEqual(
    detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura', 'reintegro'],
  );
  assert.equal(
    detalle.cuerpo.operaciones.find((operacion) => operacion.tipo === 'reintegro').importe,
    10,
  );

  // El saldo restante se devuelve completo y la orden queda sin saldo.
  const restanteCentavos = Math.round((orden.importe - ordenParcial.reintegrado) * 100);
  const total = await reintegrar(app, operador.token, orden.id, {
    importe: restanteCentavos / 100,
    motivo: 'Devolución del saldo restante.',
  });
  assert.equal(total.estado, 201, JSON.stringify(total.cuerpo));
  assert.equal(total.cuerpo.orden.estado, 'reintegrada_total');
  assert.equal(total.cuerpo.orden.reintegrado, orden.importe);
  assert.equal(total.cuerpo.operacion.tipo, 'reintegro');

  // Ya no queda saldo: el estado deja de admitir reintegros.
  const sinSaldo = await reintegrar(app, operador.token, orden.id, {
    importe: 0.01,
    motivo: 'Intento posterior al reintegro total.',
  });
  assert.equal(sinSaldo.estado, 409);
  assert.equal(sinSaldo.cuerpo.error.codigo, 'ORDEN_NO_REINTEGRABLE');
  assert.equal(sinSaldo.cuerpo.orden, undefined);
});

test('un reintegro mayor al saldo responde 409 REINTEGRO_INVALIDO sin escribir', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);

  const excedido = await reintegrar(app, operador.token, orden.id, {
    importe: orden.importe + 0.01,
    motivo: 'Intento de devolver más de lo capturado.',
  });
  assert.equal(excedido.estado, 409);
  assert.equal(excedido.cuerpo.error.codigo, 'REINTEGRO_INVALIDO');
  assert.equal(excedido.cuerpo.orden, undefined);
  assert.equal(excedido.cuerpo.operacion, undefined);

  const detalle = await detalleOrden(app, operador.token, orden.id);
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.orden.estado, 'capturada');
  assert.equal(detalle.cuerpo.orden.reintegrado, 0);
  assert.deepEqual(
    detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura'],
  );
});

test('una orden pendiente no admite reintegros', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { orden } = await viajeCapturado(app, { conMetodo: false });
  assert.equal(orden.estado, 'pendiente');
  const operador = await sesionOperador(app);

  const respuesta = await reintegrar(app, operador.token, orden.id, {
    importe: 1,
    motivo: 'La orden nunca se capturó.',
  });
  assert.equal(respuesta.estado, 409);
  assert.equal(respuesta.cuerpo.error.codigo, 'ORDEN_NO_REINTEGRABLE');
  assert.equal(respuesta.cuerpo.orden, undefined);
  assert.equal(respuesta.cuerpo.operacion, undefined);
});

test('sólo operadores y administradores pueden reintegrar', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await viajeCapturado(app);
  const segundo = await viajeCapturado(app);

  for (const [actor, nombre] of [
    [primero.cliente, 'pasajero'],
    [primero.conductor, 'chofer'],
  ]) {
    const denegado = await reintegrar(app, actor.token, primero.orden.id, {
      importe: 1,
      motivo: 'Intento sin rol de operación.',
    });
    assert.equal(denegado.estado, 403, nombre);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', nombre);
    assert.equal(denegado.cuerpo.orden, undefined, nombre);
  }

  const operador = await sesionOperador(app);
  const delOperador = await reintegrar(app, operador.token, primero.orden.id, {
    importe: 1,
    motivo: 'Reintegro autorizado a operación.',
  });
  assert.equal(delOperador.estado, 201, JSON.stringify(delOperador.cuerpo));

  const administrador = await sesionAdministrador(app);
  const delAdministrador = await reintegrar(app, administrador.token, segundo.orden.id, {
    importe: 1,
    motivo: 'Reintegro autorizado a administración.',
  });
  assert.equal(delAdministrador.estado, 201, JSON.stringify(delAdministrador.cuerpo));
  assert.equal(delAdministrador.cuerpo.orden.estado, 'reintegrada_parcial');
});

test('la Idempotency-Key devuelve el mismo reintegro y no duplica la operación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { orden } = await viajeCapturado(app);
  const operador = await sesionOperador(app);
  const clave = `reintegro-${randomUUID()}`;
  const cuerpo = { importe: 5, motivo: 'Devolución idempotente de prueba.' };

  const primera = await reintegrar(app, operador.token, orden.id, cuerpo, { clave });
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
  assert.equal(primera.encabezados.get('idempotent-replayed'), null);

  const repetida = await reintegrar(app, operador.token, orden.id, cuerpo, { clave });
  assert.equal(repetida.estado, 201, JSON.stringify(repetida.cuerpo));
  assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetida.cuerpo, primera.cuerpo);

  const detalle = await detalleOrden(app, operador.token, orden.id);
  assert.equal(detalle.cuerpo.orden.reintegrado, 5);
  assert.equal(
    detalle.cuerpo.operaciones.filter((operacion) => operacion.tipo === 'reintegro').length,
    1,
  );

  // La misma clave con otro cuerpo no registra un segundo movimiento.
  const conflicto = await reintegrar(app, operador.token, orden.id, {
    importe: 6,
    motivo: 'Otro cuerpo con la misma clave.',
  }, { clave });
  assert.equal(conflicto.estado, 409);
  assert.equal(conflicto.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_REUTILIZADA');
  assert.equal(conflicto.cuerpo.orden, undefined);

  const despues = await detalleOrden(app, operador.token, orden.id);
  assert.equal(despues.cuerpo.orden.reintegrado, 5);
  assert.equal(
    despues.cuerpo.operaciones.filter((operacion) => operacion.tipo === 'reintegro').length,
    1,
  );
});

test('el alta de reintegro valida cuerpo, identificadores y campos de prototipo',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { orden } = await viajeCapturado(app);
    const operador = await sesionOperador(app);
    const valido = { importe: 1, motivo: 'Motivo válido.' };

    const invalidos = [
      ['cuerpo vacío', {}],
      ['importe cero', { ...valido, importe: 0 }],
      ['importe negativo', { ...valido, importe: -1 }],
      ['importe como texto', { ...valido, importe: '10' }],
      ['motivo corto', { ...valido, motivo: 'abc' }],
      ['motivo largo', { ...valido, motivo: 'x'.repeat(301) }],
      ['motivo en blanco', { ...valido, motivo: '     ' }],
      ['actor en el cuerpo', { ...valido, actorUsuarioId: randomUUID() }],
      ['orden en el cuerpo', { ...valido, ordenId: randomUUID() }],
      ['usuario en el cuerpo', { ...valido, usuarioId: randomUUID() }],
      ['PAN', { ...valido, pan: '4111111111111111' }],
      ['CVV', { ...valido, cvv: '123' }],
      ['token', { ...valido, token: 'tok_visa_4242' }],
      ['snake_case', { ...valido, actor_usuario_id: randomUUID() }],
    ];
    for (const [nombre, body] of invalidos) {
      const respuesta = await reintegrar(app, operador.token, orden.id, body);
      assert.equal(respuesta.estado, 400, nombre);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
      assert.equal(respuesta.cuerpo.orden, undefined, nombre);
      assert.equal(respuesta.cuerpo.operacion, undefined, nombre);
    }

    const contaminado = JSON.parse(
      `{"importe":1,"motivo":"Motivo válido.","__proto__":{"rol":"administrador"}}`,
    );
    for (const [nombre, body] of [
      ['__proto__', contaminado],
      ['constructor.prototype', {
        ...valido,
        constructor: { prototype: { rol: 'administrador' } },
      }],
    ]) {
      const respuesta = await reintegrar(app, operador.token, orden.id, body);
      assert.equal(respuesta.estado, 400, nombre);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    }

    for (const idInvalido of [
      'no-es-uuid',
      '__proto__',
      'constructor',
      encodeURIComponent("' OR 1=1 --"),
      encodeURIComponent('1;DROP TABLE tarifas.ordenes;--'),
    ]) {
      const respuesta = await reintegrar(app, operador.token, idInvalido, valido);
      assert.equal(respuesta.estado, 400, idInvalido);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
      assert.equal(respuesta.cuerpo.orden, undefined, idInvalido);
    }

    // Ninguna petición inválida escribió: la orden sigue capturada y sin reintegros.
    const detalle = await detalleOrden(app, operador.token, orden.id);
    assert.equal(detalle.estado, 200);
    assert.equal(detalle.cuerpo.orden.estado, 'capturada');
    assert.equal(detalle.cuerpo.orden.reintegrado, 0);
    assert.deepEqual(
      detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
      ['autorizacion', 'captura'],
    );

    // Tampoco se filtran tokens, PAN ni datos internos en las respuestas exitosas.
    const exitoso = await reintegrar(app, operador.token, orden.id, valido);
    assert.equal(exitoso.estado, 201);
    const serializado = JSON.stringify([exitoso.cuerpo, detalle.cuerpo]);
    for (const prohibido of [
      'detalle', 'actorUsuarioId', 'tok_visa_4242', 'sim-visa-4242',
      '4111111111111111', 'hashContrasena',
    ]) {
      assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
    }
  });
