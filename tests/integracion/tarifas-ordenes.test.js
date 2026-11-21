import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import {
  iniciarViaje, sesionAdministrador, sesionOperador, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const CAMPOS_ORDEN = [
  'actualizadoEn', 'capturadoEn', 'comision', 'conductorUsuarioId', 'creadoEn', 'estado',
  'id', 'importe', 'metodoPagoId', 'moneda', 'motivoEstado', 'neto', 'reglaReparto',
  'reintegrado', 'reservaId', 'tipo', 'usuarioId', 'viajeId',
];
const CAMPOS_OPERACION = [
  'estado', 'id', 'importe', 'moneda', 'ocurridoEn', 'ordenId', 'referencia', 'tipo',
];

/** Sesión de un rol arbitrario; el conductor de un viaje se arma con `viajeAsignado`. */
async function sesion(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso, email };
}

async function registrarMetodo(app, token, body) {
  const respuesta = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token, body,
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.metodo;
}

async function finalizarViaje(app, {
  cliente, conductor, viaje, distanciaMetros = 2_450, duracionSegundos = 600,
}) {
  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST',
    token: conductor.token,
    body: { distanciaMetros, duracionSegundos },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
  return finalizacion.cuerpo.viaje;
}

async function ordenesDelViaje(app, token, viajeId) {
  const respuesta = await peticion(app.baseUrl, `/tarifas/viajes/${viajeId}`, { token });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo;
}

function pagar(app, token, ordenId, { body, clave } = {}) {
  return peticion(app.baseUrl, `/tarifas/me/ordenes/${ordenId}/pago`, {
    method: 'POST',
    token,
    body: body ?? {},
    headers: clave ? { 'idempotency-key': clave } : {},
  });
}

test('GET /tarifas/viajes/:viajeId resume la tarifa y autoriza a las partes', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje, administrador } = await viajeAsignado(app);
  await finalizarViaje(app, { cliente, conductor, viaje });

  const propia = await peticion(app.baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: cliente.token,
  });
  assert.equal(propia.estado, 200, JSON.stringify(propia.cuerpo));
  assert.deepEqual(Object.keys(propia.cuerpo).sort(), ['ordenes', 'tarifa', 'viajeId']);
  assert.equal(propia.cuerpo.viajeId, viaje.id);
  // 800 + 300 * 2,45 km + 50 * 10 min = 2.035,00.
  assert.deepEqual(propia.cuerpo.tarifa, {
    importe: 2_035,
    moneda: 'ARS',
    reglaReparto: 'partes_iguales',
    versionParametros: 1,
    cantidadPasajeros: 1,
  });

  assert.equal(propia.cuerpo.ordenes.length, 1);
  const [orden] = propia.cuerpo.ordenes;
  assert.deepEqual(Object.keys(orden).sort(), CAMPOS_ORDEN);
  assert.equal(orden.viajeId, viaje.id);
  assert.equal(orden.usuarioId, cliente.usuario.id);
  assert.equal(orden.conductorUsuarioId, conductor.usuario.id);
  assert.equal(orden.importe, 2_035);
  assert.equal(orden.estado, 'pendiente');
  assert.equal(orden.motivoEstado, 'SIN_METODO_PAGO');
  assert.equal(orden.metodoPagoId, null);
  assert.equal(orden.detalle, undefined);

  // El conductor del viaje y el personal de operación leen el mismo resumen.
  for (const [actor, nombre] of [
    [conductor, 'conductor'],
    [administrador, 'administrador'],
    [await sesionOperador(app), 'operador'],
  ]) {
    const lectura = await peticion(app.baseUrl, `/tarifas/viajes/${viaje.id}`, {
      token: actor.token,
    });
    assert.equal(lectura.estado, 200, nombre);
    assert.deepEqual(lectura.cuerpo, propia.cuerpo, nombre);
  }

  // Otro pasajero no ve las órdenes ni el resumen; no se revela si el viaje existe.
  const intruso = await sesionPasajero(app);
  const ajena = await peticion(app.baseUrl, `/tarifas/viajes/${viaje.id}`, {
    token: intruso.token,
  });
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'ORDEN_AJENA');
  assert.equal(ajena.cuerpo.ordenes, undefined);
  assert.equal(ajena.cuerpo.tarifa, undefined);

  const inexistente = await peticion(app.baseUrl, `/tarifas/viajes/${randomUUID()}`, {
    token: intruso.token,
  });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'ORDEN_NO_ENCONTRADA');

  // El personal no recibe un error por un viaje sin órdenes; tampoco un resumen inventado.
  const operador = await sesionOperador(app);
  const sinOrdenes = await peticion(app.baseUrl, `/tarifas/viajes/${randomUUID()}`, {
    token: operador.token,
  });
  assert.equal(sinOrdenes.estado, 200, JSON.stringify(sinOrdenes.cuerpo));
  assert.deepEqual(Object.keys(sinOrdenes.cuerpo).sort(), ['ordenes', 'viajeId']);
  assert.deepEqual(sinOrdenes.cuerpo.ordenes, []);
  assert.equal(sinOrdenes.cuerpo.tarifa, undefined);

  for (const idInvalido of ['no-es-uuid', '123', encodeURIComponent("' OR 1=1 --")]) {
    const invalido = await peticion(app.baseUrl, `/tarifas/viajes/${idInvalido}`, {
      token: cliente.token,
    });
    assert.equal(invalido.estado, 400, idInvalido);
    assert.equal(invalido.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
    assert.equal(invalido.cuerpo.ordenes, undefined, idInvalido);
  }
});

test('el pago captura una sola vez y la Idempotency-Key devuelve la misma captura',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, conductor, viaje } = await viajeAsignado(app);
    await finalizarViaje(app, { cliente, conductor, viaje });

    const metodo = await registrarMetodo(app, cliente.token, {
      token: 'tok_visa_4242', alias: 'Personal',
    });
    assert.equal(metodo.predeterminado, true);

    const { ordenes: [pendiente] } = await ordenesDelViaje(app, cliente.token, viaje.id);
    assert.equal(pendiente.estado, 'pendiente');

    const clave = `pago-${randomUUID()}`;
    const primera = await pagar(app, cliente.token, pendiente.id, {
      body: { metodoPagoId: metodo.id }, clave,
    });
    assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
    assert.equal(primera.encabezados.get('idempotent-replayed'), null);
    const capturada = primera.cuerpo.orden;
    assert.equal(capturada.estado, 'capturada');
    assert.equal(capturada.importe, 2_035);
    assert.equal(capturada.metodoPagoId, metodo.id);
    assert.equal(capturada.motivoEstado, null);
    // Comisión del 20 %: 407,00; neto 1.628,00.
    assert.equal(capturada.comision, 407);
    assert.equal(capturada.neto, 1_628);
    assert.ok(capturada.capturadoEn);

    const repetida = await pagar(app, cliente.token, pendiente.id, {
      body: { metodoPagoId: metodo.id }, clave,
    });
    assert.equal(repetida.estado, 200);
    assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
    assert.deepEqual(repetida.cuerpo, primera.cuerpo);

    // Otra clave sobre una orden ya capturada no cobra otra vez: devuelve la misma orden.
    const conOtraClave = await pagar(app, cliente.token, pendiente.id, {
      clave: `pago-${randomUUID()}`,
    });
    assert.equal(conOtraClave.estado, 200, JSON.stringify(conOtraClave.cuerpo));
    assert.equal(conOtraClave.cuerpo.orden.estado, 'capturada');
    assert.equal(conOtraClave.cuerpo.orden.capturadoEn, capturada.capturadoEn);

    const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${pendiente.id}`, {
      token: cliente.token,
    });
    assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
    assert.deepEqual(Object.keys(detalle.cuerpo).sort(), ['operaciones', 'orden']);
    assert.deepEqual(
      detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort(),
      ['autorizacion', 'captura'],
    );
    assert.equal(detalle.cuerpo.operaciones.length, 2);
    assert.equal(
      detalle.cuerpo.operaciones.find((operacion) => operacion.tipo === 'captura').referencia,
      `sim-cap-${pendiente.id}`,
    );
    assert.equal(
      detalle.cuerpo.operaciones.find((operacion) => operacion.tipo === 'autorizacion').referencia,
      `sim-aut-${pendiente.id}`,
    );

    // La misma clave con otro cuerpo válido es un conflicto, no un segundo cobro.
    const conflicto = await pagar(app, cliente.token, pendiente.id, { clave });
    assert.equal(conflicto.estado, 409);
    assert.equal(conflicto.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_REUTILIZADA');
  });

test('un rechazo deja la orden pendiente y el reintento con otro método la captura',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, conductor, viaje } = await viajeAsignado(app);
    const rechazo = await registrarMetodo(app, cliente.token, {
      token: 'tok_rechazo_0000', alias: 'Fondos insuficientes',
    });
    assert.equal(rechazo.predeterminado, true);

    await finalizarViaje(app, { cliente, conductor, viaje });
    const { ordenes: [orden] } = await ordenesDelViaje(app, cliente.token, viaje.id);
    assert.equal(orden.estado, 'pendiente');
    assert.equal(orden.motivoEstado, 'PAGO_RECHAZADO');
    assert.equal(orden.metodoPagoId, rechazo.id);

    // Sin cuerpo se usa el predeterminado, que es el método de rechazo.
    const rechazado = await pagar(app, cliente.token, orden.id);
    assert.equal(rechazado.estado, 402);
    assert.equal(rechazado.cuerpo.error.codigo, 'PAGO_RECHAZADO');
    assert.equal(rechazado.cuerpo.orden, undefined);

    // Un segundo intento fallido no duplica el rechazo en el historial.
    const otroRechazo = await pagar(app, cliente.token, orden.id);
    assert.equal(otroRechazo.estado, 402);

    const visa = await registrarMetodo(app, cliente.token, {
      token: 'tok_visa_4242', alias: 'Visa',
    });
    assert.equal(visa.predeterminado, false);

    const pagado = await pagar(app, cliente.token, orden.id, {
      body: { metodoPagoId: visa.id },
    });
    assert.equal(pagado.estado, 200, JSON.stringify(pagado.cuerpo));
    assert.equal(pagado.cuerpo.orden.estado, 'capturada');
    assert.equal(pagado.cuerpo.orden.metodoPagoId, visa.id);
    assert.equal(pagado.cuerpo.orden.motivoEstado, null);

    const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
      token: cliente.token,
    });
    assert.equal(detalle.estado, 200);
    const tipos = detalle.cuerpo.operaciones.map((operacion) => operacion.tipo).sort();
    assert.deepEqual(tipos, ['autorizacion', 'captura', 'rechazo']);
    assert.equal(
      detalle.cuerpo.operaciones.filter((operacion) => operacion.tipo === 'rechazo').length,
      1,
    );
    assert.equal(
      detalle.cuerpo.operaciones.find((operacion) => operacion.tipo === 'rechazo').referencia,
      `sim-rechazo-${orden.id}`,
    );
  });

test('GET /tarifas/me/pagos pagina sólo las órdenes del pasajero', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const primero = await viajeAsignado(app);
  await finalizarViaje(app, primero);

  // Segundo viaje del mismo pasajero: la segunda orden pertenece al mismo historial.
  const segundo = await viajeAsignado(app, { pasajero: primero.cliente });
  await finalizarViaje(app, segundo);

  const primeraPagina = await peticion(app.baseUrl, '/tarifas/me/pagos?limite=1', {
    token: primero.cliente.token,
  });
  assert.equal(primeraPagina.estado, 200, JSON.stringify(primeraPagina.cuerpo));
  assert.equal(primeraPagina.cuerpo.total, 2);
  assert.equal(primeraPagina.cuerpo.ordenes.length, 1);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '1');
  assert.deepEqual(Object.keys(primeraPagina.cuerpo.ordenes[0]).sort(), CAMPOS_ORDEN);
  assert.equal(primeraPagina.cuerpo.ordenes[0].usuarioId, primero.cliente.usuario.id);

  const segundaPagina = await peticion(app.baseUrl, '/tarifas/me/pagos?limite=1&cursor=1', {
    token: primero.cliente.token,
  });
  assert.equal(segundaPagina.estado, 200);
  assert.equal(segundaPagina.cuerpo.total, 2);
  assert.equal(segundaPagina.cuerpo.ordenes.length, 1);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);
  assert.notEqual(
    segundaPagina.cuerpo.ordenes[0].id,
    primeraPagina.cuerpo.ordenes[0].id,
  );
  assert.deepEqual(
    [primeraPagina.cuerpo.ordenes[0].viajeId, segundaPagina.cuerpo.ordenes[0].viajeId].sort(),
    [primero.viaje.id, segundo.viaje.id].sort(),
  );

  // El historial de otro pasajero no incluye estas órdenes.
  const ajeno = await sesionPasajero(app);
  const vacio = await peticion(app.baseUrl, '/tarifas/me/pagos', { token: ajeno.token });
  assert.equal(vacio.estado, 200);
  assert.deepEqual(vacio.cuerpo, { ordenes: [], siguienteCursor: null, total: 0 });

  for (const [nombre, ruta] of [
    ['límite cero', '/tarifas/me/pagos?limite=0'],
    ['límite excesivo', '/tarifas/me/pagos?limite=101'],
    ['cursor con letras', '/tarifas/me/pagos?cursor=abc'],
    ['límite no numérico', '/tarifas/me/pagos?limite=abc'],
    ['campo desconocido', '/tarifas/me/pagos?otro=1'],
  ]) {
    const invalido = await peticion(app.baseUrl, ruta, { token: primero.cliente.token });
    assert.equal(invalido.estado, 400, nombre);
    assert.equal(invalido.cuerpo.ordenes, undefined, nombre);
    assert.ok(
      ['LIMITE_INVALIDO', 'CURSOR_INVALIDO', 'DATOS_INVALIDOS'].includes(
        invalido.cuerpo.error.codigo,
      ),
      `${nombre}: ${invalido.cuerpo.error.codigo}`,
    );
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    const denegado = await peticion(app.baseUrl, '/tarifas/me/pagos', { token: actor.token });
    assert.equal(denegado.estado, 403, rol);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE', rol);
    assert.equal(denegado.cuerpo.ordenes, undefined, rol);
  }
});

test('GET /tarifas/ordenes/:ordenId devuelve orden y operaciones sin datos internos',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, conductor, viaje, administrador } = await viajeAsignado(app);
    await registrarMetodo(app, cliente.token, { token: 'tok_visa_4242', alias: 'Personal' });
    await finalizarViaje(app, { cliente, conductor, viaje });

    const { ordenes: [orden] } = await ordenesDelViaje(app, cliente.token, viaje.id);
    assert.equal(orden.estado, 'capturada');
    assert.equal(orden.metodoPagoId !== null, true);

    const propia = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
      token: cliente.token,
    });
    assert.equal(propia.estado, 200, JSON.stringify(propia.cuerpo));
    assert.deepEqual(Object.keys(propia.cuerpo).sort(), ['operaciones', 'orden']);
    assert.deepEqual(propia.cuerpo.orden, orden);
    assert.equal(propia.cuerpo.operaciones.length, 2);
    for (const operacion of propia.cuerpo.operaciones) {
      assert.deepEqual(Object.keys(operacion).sort(), CAMPOS_OPERACION);
      assert.equal(operacion.ordenId, orden.id);
      assert.equal(operacion.datos, undefined);
      assert.equal(operacion.actorUsuarioId, undefined);
      assert.equal(operacion.importe, 2_035);
    }

    // Conductor del viaje y personal de operación también leen el detalle.
    for (const [actor, nombre] of [
      [conductor, 'conductor'],
      [administrador, 'administrador'],
      [await sesionOperador(app), 'operador'],
    ]) {
      const lectura = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
        token: actor.token,
      });
      assert.equal(lectura.estado, 200, nombre);
      assert.deepEqual(lectura.cuerpo, propia.cuerpo, nombre);
    }

    const intruso = await sesionPasajero(app);
    const ajena = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
      token: intruso.token,
    });
    assert.equal(ajena.estado, 403);
    assert.equal(ajena.cuerpo.error.codigo, 'ORDEN_AJENA');
    assert.equal(ajena.cuerpo.operaciones, undefined);

    const inexistente = await peticion(app.baseUrl, `/tarifas/ordenes/${randomUUID()}`, {
      token: cliente.token,
    });
    assert.equal(inexistente.estado, 404);
    assert.equal(inexistente.cuerpo.error.codigo, 'ORDEN_NO_ENCONTRADA');

    for (const idInvalido of ['no-es-uuid', encodeURIComponent('__proto__')]) {
      const invalido = await peticion(app.baseUrl, `/tarifas/ordenes/${idInvalido}`, {
        token: cliente.token,
      });
      assert.equal(invalido.estado, 400, idInvalido);
      assert.equal(invalido.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
      assert.equal(invalido.cuerpo.operaciones, undefined, idInvalido);
    }

    // Nada de detalle interno, tokens, PAN/CVV ni actor de las operaciones.
    const serializado = JSON.stringify(propia.cuerpo);
    for (const prohibido of [
      'detalle', 'actorUsuarioId', 'sim-visa-4242', 'tok_visa_4242', 'pan', 'cvv',
      'hashContrasena', cliente.email,
    ]) {
      assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
    }
  });

test('las rutas de órdenes exigen sesión y el rol correcto', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const ordenId = randomUUID();
  const viajeId = randomUUID();
  const protegidas = [
    ['GET', `/tarifas/viajes/${viajeId}`, undefined],
    ['GET', '/tarifas/me/pagos', undefined],
    ['GET', `/tarifas/ordenes/${ordenId}`, undefined],
    ['POST', `/tarifas/me/ordenes/${ordenId}/pago`, {}],
  ];

  for (const [metodo, ruta, body] of protegidas) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.orden, undefined, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.ordenes, undefined, `${metodo} ${ruta}`);
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    for (const [metodo, ruta, body] of [
      ['GET', '/tarifas/me/pagos', undefined],
      ['POST', `/tarifas/me/ordenes/${ordenId}/pago`, {}],
    ]) {
      const respuesta = await peticion(app.baseUrl, ruta, {
        method: metodo, token: actor.token, body,
      });
      assert.equal(respuesta.estado, 403, `${rol} ${metodo} ${ruta}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(respuesta.cuerpo.orden, undefined);
    }

    // Las dos lecturas compartidas admiten a los cuatro roles; el resultado lo decide el
    // dominio según la participación en el viaje, no el rol.
    const viaje = await peticion(app.baseUrl, `/tarifas/viajes/${viajeId}`, {
      token: actor.token,
    });
    if (rol === 'chofer') {
      // Un chofer es parte del viaje, no personal: sin órdenes recibe 404 y ningún listado.
      assert.equal(viaje.estado, 404, `${rol} viaje`);
      assert.equal(viaje.cuerpo.error.codigo, 'ORDEN_NO_ENCONTRADA', `${rol} viaje`);
      assert.equal(viaje.cuerpo.ordenes, undefined, `${rol} viaje`);
      assert.equal(viaje.cuerpo.tarifa, undefined, `${rol} viaje`);
    } else {
      // El personal recibe el listado vacío, sin un resumen de tarifa inventado.
      assert.equal(viaje.estado, 200, `${rol} viaje`);
      assert.deepEqual(viaje.cuerpo, { viajeId, ordenes: [] }, `${rol} viaje`);
    }

    const orden = await peticion(app.baseUrl, `/tarifas/ordenes/${ordenId}`, {
      token: actor.token,
    });
    assert.equal(orden.estado, 404, `${rol} orden`);
    assert.equal(orden.cuerpo.error.codigo, 'ORDEN_NO_ENCONTRADA');
  }
});

test('el pago valida el cuerpo y rechaza campos desconocidos y de prototipo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await finalizarViaje(app, { cliente, conductor, viaje });
  const { ordenes: [orden] } = await ordenesDelViaje(app, cliente.token, viaje.id);

  const invalidos = [
    ['PAN', { pan: '4111111111111111' }],
    ['CVV', { cvv: '123' }],
    ['token', { token: 'tok_visa_4242' }],
    ['titular', { titular: 'Persona de prueba' }],
    ['usuarioId', { usuarioId: randomUUID() }],
    ['método no UUID', { metodoPagoId: 'no-es-uuid' }],
    ['campo snake_case', { metodo_pago_id: randomUUID() }],
  ];
  for (const [nombre, body] of invalidos) {
    const respuesta = await pagar(app, cliente.token, orden.id, { body });
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.orden, undefined, nombre);
  }

  const contaminado = JSON.parse(
    `{"metodoPagoId":${JSON.stringify(randomUUID())},"__proto__":{"rol":"administrador"}}`,
  );
  for (const [nombre, body] of [
    ['__proto__', contaminado],
    ['constructor.prototype', {
      metodoPagoId: randomUUID(),
      constructor: { prototype: { rol: 'administrador' } },
    }],
  ]) {
    const respuesta = await pagar(app, cliente.token, orden.id, { body });
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.orden, undefined, nombre);
  }

  for (const idInvalido of [
    '__proto__',
    'constructor',
    'prototype',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.ordenes;--'),
  ]) {
    const respuesta = await pagar(app, cliente.token, idInvalido, {
      body: { metodoPagoId: randomUUID() },
    });
    assert.equal(respuesta.estado, 400, idInvalido);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
  }

  // Ninguna petición inválida tocó la orden: sigue pendiente y sin operaciones.
  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: cliente.token,
  });
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.orden.estado, 'pendiente');
  assert.equal(detalle.cuerpo.orden.motivoEstado, 'SIN_METODO_PAGO');
  assert.deepEqual(detalle.cuerpo.operaciones, []);
});

test('una captura fallida responde 502 y la clave de idempotencia se libera', async (t) => {
  const pasarelaRota = {
    async autorizar({ orden }) {
      return { estado: 'autorizada', referencia: `sim-aut-${orden.id}` };
    },
    async capturar() {
      return { estado: 'rechazada', motivo: 'CAPTURA_NO_DISPONIBLE' };
    },
  };
  const app = await crearAppDePrueba({}, { pasarelaPagos: pasarelaRota });
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await finalizarViaje(app, { cliente, conductor, viaje });
  // La pasarela rota tampoco capturó al finalizar: la orden quedó pendiente como siempre.
  await registrarMetodo(app, cliente.token, { token: 'tok_visa_4242' });
  const { ordenes: [orden] } = await ordenesDelViaje(app, cliente.token, viaje.id);

  const clave = `pago-${randomUUID()}`;
  const fallo = await pagar(app, cliente.token, orden.id, { clave });
  assert.equal(fallo.estado, 502, JSON.stringify(fallo.cuerpo));
  assert.equal(fallo.cuerpo.error.codigo, 'PAGO_NO_CAPTURADO');
  assert.equal(fallo.cuerpo.orden, undefined);

  const detalle = await peticion(app.baseUrl, `/tarifas/ordenes/${orden.id}`, {
    token: cliente.token,
  });
  assert.equal(detalle.cuerpo.orden.estado, 'autorizada');
  assert.equal(detalle.cuerpo.orden.motivoEstado, 'CAPTURA_NO_DISPONIBLE');
  assert.deepEqual(
    detalle.cuerpo.operaciones.map((operacion) => operacion.tipo),
    ['autorizacion'],
  );

  // La clave no quedó tomada: el reintento vuelve a entrar y ahora choca con el estado.
  const reintento = await pagar(app, cliente.token, orden.id, { clave });
  assert.equal(reintento.estado, 409);
  assert.equal(reintento.cuerpo.error.codigo, 'ORDEN_NO_PAGABLE');
});

test('sin método de pago el pago responde 409 SIN_METODO_PAGO', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await finalizarViaje(app, { cliente, conductor, viaje });
  const { ordenes: [orden] } = await ordenesDelViaje(app, cliente.token, viaje.id);

  const respuesta = await pagar(app, cliente.token, orden.id);
  assert.equal(respuesta.estado, 409);
  assert.equal(respuesta.cuerpo.error.codigo, 'SIN_METODO_PAGO');
  assert.equal(respuesta.cuerpo.orden, undefined);

  // Un método de otro pasajero no se puede usar aunque se conozca el identificador.
  const otro = await sesionPasajero(app);
  const metodoAjeno = await registrarMetodo(app, otro.token, { token: 'tok_visa_4242' });
  const denegado = await pagar(app, cliente.token, orden.id, {
    body: { metodoPagoId: metodoAjeno.id },
  });
  assert.equal(denegado.estado, 403);
  assert.equal(denegado.cuerpo.error.codigo, 'METODO_PAGO_AJENO');
  assert.equal(denegado.cuerpo.orden, undefined);

  // Tapar el dueño con el cuerpo tampoco sirve: la orden no es del actor.
  const intruso = await sesionPasajero(app);
  const ordenAjena = await pagar(app, intruso.token, orden.id, {
    body: { metodoPagoId: metodoAjeno.id },
  });
  assert.equal(ordenAjena.estado, 403);
  assert.equal(ordenAjena.cuerpo.error.codigo, 'ORDEN_AJENA');
});

test('una orden inexistente con el rol correcto responde 404 en el pago', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente } = await viajeAsignado(app);
  const respuesta = await pagar(app, cliente.token, randomUUID());
  assert.equal(respuesta.estado, 404);
  assert.equal(respuesta.cuerpo.error.codigo, 'ORDEN_NO_ENCONTRADA');
  assert.equal(respuesta.cuerpo.orden, undefined);

  // El rol administrativo no puede pagar aunque la orden exista.
  const administrador = await sesionAdministrador(app);
  const denegado = await peticion(app.baseUrl, `/tarifas/me/ordenes/${randomUUID()}/pago`, {
    method: 'POST', token: administrador.token, body: {},
  });
  assert.equal(denegado.estado, 403);
  assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
});
