import test from 'node:test';
import assert from 'node:assert/strict';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioMetodosPagoMemoria } from '../../../src/infra/memoria/tarifas/repositorioMetodosPagoMemoria.js';
import { crearTokenizadorSimulado } from '../../../src/infra/tarifas/tokenizadorSimulado.js';

const PASAJERO = { id: 'pasajero-pagos-1', rol: 'pasajero' };
const OTRO_PASAJERO = { id: 'pasajero-pagos-2', rol: 'pasajero' };
const CHOFER = { id: 'chofer-pagos-1', rol: 'chofer' };
const ADMINISTRADOR = { id: 'admin-pagos-1', rol: 'administrador' };

const CAMPOS_PUBLICOS = [
  'actualizadoEn', 'alias', 'creadoEn', 'estado', 'id', 'marca', 'predeterminado', 'tipo',
  'ultimos4',
];

function relojControlable(inicio = new Date('2026-11-21T12:00:00.000Z')) {
  let actual = new Date(inicio);
  return {
    ahora: () => new Date(actual),
    avanzar: (ms = 1_000) => {
      actual = new Date(actual.getTime() + ms);
      return new Date(actual);
    },
  };
}

function armar({ conMediosDePago = true } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioTarifasMemoria();
  const repositorioMetodosPago = crearRepositorioMetodosPagoMemoria();
  const servicio = crearServicioTarifas({
    repositorio,
    ...(conMediosDePago
      ? { repositorioMetodosPago, tokenizador: crearTokenizadorSimulado() }
      : {}),
    servicioMapas: null,
    reloj,
    cotizacionTtlMs: 600_000,
  });
  return { servicio, repositorioMetodosPago, reloj };
}

async function registrar(servicio, reloj, {
  actor = PASAJERO,
  token = 'tok_visa_4242',
  alias,
} = {}) {
  const { metodo } = await servicio.registrarMetodoPago({
    actor,
    datos: { token, ...(alias === undefined ? {} : { alias }) },
  });
  reloj.avanzar();
  return metodo;
}

function codigoEsperado(codigo, estadoHttp) {
  return (error) => error.codigo === codigo && error.estadoHttp === estadoHttp;
}

test('el tokenizador simulado enmascara la marca y los últimos cuatro dígitos', async () => {
  const tokenizador = crearTokenizadorSimulado();

  assert.deepEqual(await tokenizador.tokenizar({ token: 'tok_visa_4242' }), {
    marca: 'visa',
    ultimos4: '4242',
    referencia: 'sim-visa-4242',
  });
  assert.deepEqual(await tokenizador.tokenizar({ token: 'tok_mastercard_5555' }), {
    marca: 'mastercard',
    ultimos4: '5555',
    referencia: 'sim-mastercard-5555',
  });
  // El token de rechazo es un método válido; los cobros se rechazarán en un corte posterior.
  assert.deepEqual(await tokenizador.tokenizar({ token: 'tok_rechazo_0000' }), {
    marca: 'simulada',
    ultimos4: '0000',
    referencia: 'sim-rechazo-0000',
  });

  for (const token of [
    'tok_desconocido_9999', 'tok_visa_1111', 'visa_4242', '', '__proto__', 'constructor',
  ]) {
    await assert.rejects(
      () => tokenizador.tokenizar({ token }),
      codigoEsperado('METODO_PAGO_INVALIDO', 400),
      token,
    );
  }
  await assert.rejects(
    () => tokenizador.tokenizar({ token: { toString: () => 'tok_visa_4242' } }),
    codigoEsperado('METODO_PAGO_INVALIDO', 400),
  );
});

test('el alta publica el método sin token ni dueño y guarda la referencia tokenizada', async () => {
  const { servicio, repositorioMetodosPago, reloj } = armar();

  const metodo = await registrar(servicio, reloj, { alias: '  Personal  ' });
  assert.deepEqual(Object.keys(metodo).sort(), CAMPOS_PUBLICOS);
  assert.equal(metodo.tipo, 'tarjeta_simulada');
  assert.equal(metodo.marca, 'visa');
  assert.equal(metodo.ultimos4, '4242');
  assert.equal(metodo.alias, 'Personal');
  assert.equal(metodo.predeterminado, true);
  assert.equal(metodo.estado, 'activo');
  assert.equal(metodo.usuarioId, undefined);
  assert.equal(metodo.token, undefined);
  assert.equal(metodo.pan, undefined);
  assert.equal(metodo.cvv, undefined);

  const guardado = await repositorioMetodosPago.buscarPorId(metodo.id);
  assert.ok(guardado);
  assert.equal(guardado.usuarioId, PASAJERO.id);
  assert.equal(guardado.tipo, 'tarjeta_simulada');
  // Lo único persistido es la referencia; el token original nunca llega al repositorio.
  assert.equal(guardado.token, 'sim-visa-4242');
  assert.equal(guardado.aPublico().token, undefined);
  assert.equal(guardado.aPublico().usuarioId, undefined);

  const segundo = await registrar(servicio, reloj, {
    token: 'tok_mastercard_5555',
    alias: 'Trabajo',
  });
  assert.equal(segundo.predeterminado, false);
  assert.equal(segundo.marca, 'mastercard');
  assert.equal(segundo.ultimos4, '5555');

  const { metodos } = await servicio.listarMetodosPago({ actor: PASAJERO });
  assert.equal(metodos.length, 2);
  assert.equal(metodos.filter((item) => item.predeterminado).length, 1);
  assert.equal(metodos[0].id, segundo.id);
});

test('el alias es opcional en el alta y se valida en el dominio', async () => {
  const { servicio, reloj } = armar();

  const sinAlias = await registrar(servicio, reloj);
  assert.equal(sinAlias.alias, null);

  for (const alias of ['', '   ', 'x'.repeat(51), 42, { nombre: 'Personal' }]) {
    await assert.rejects(
      () => servicio.registrarMetodoPago({
        actor: PASAJERO,
        datos: { token: 'tok_visa_4242', alias },
      }),
      codigoEsperado('METODO_PAGO_INVALIDO', 400),
      JSON.stringify(alias),
    );
  }

  const recortado = await registrar(servicio, reloj, { alias: '  Casa  ' });
  assert.equal(recortado.alias, 'Casa');
});

test('el primero activo es predeterminado y el tope de diez métodos se respeta', async () => {
  const { servicio, reloj } = armar();

  const primero = await registrar(servicio, reloj);
  assert.equal(primero.predeterminado, true);

  for (let indice = 2; indice <= 10; indice += 1) {
    const metodo = await registrar(servicio, reloj, { alias: `Método ${indice}` });
    assert.equal(metodo.predeterminado, false, `método ${indice}`);
  }

  await assert.rejects(
    () => servicio.registrarMetodoPago({
      actor: PASAJERO,
      datos: { token: 'tok_visa_4242' },
    }),
    codigoEsperado('LIMITE_METODOS_ALCANZADO', 409),
  );

  // El tope es por usuario: otro pasajero puede registrar su primer método.
  const deOtro = await registrar(servicio, reloj, { actor: OTRO_PASAJERO });
  assert.equal(deOtro.predeterminado, true);
});

test('marcar un método como predeterminado desmarca el anterior de forma atómica', async () => {
  const { servicio, repositorioMetodosPago, reloj } = armar();
  const primero = await registrar(servicio, reloj, { alias: 'Personal' });
  const segundo = await registrar(servicio, reloj, {
    token: 'tok_mastercard_5555', alias: 'Trabajo',
  });

  const { metodo } = await servicio.actualizarMetodoPago({
    actor: PASAJERO,
    metodoId: segundo.id,
    datos: { predeterminado: true },
  });
  assert.equal(metodo.id, segundo.id);
  assert.equal(metodo.predeterminado, true);

  const primeroGuardado = await repositorioMetodosPago.buscarPorId(primero.id);
  assert.equal(primeroGuardado.predeterminado, false);

  const { metodos } = await servicio.listarMetodosPago({ actor: PASAJERO });
  assert.deepEqual(
    metodos.filter((item) => item.predeterminado).map((item) => item.id),
    [segundo.id],
  );

  // Desmarcar el predeterminado deja al pasajero sin ninguno; no crea otro ni falla.
  const desmarcado = await servicio.actualizarMetodoPago({
    actor: PASAJERO,
    metodoId: segundo.id,
    datos: { predeterminado: false },
  });
  assert.equal(desmarcado.metodo.predeterminado, false);
  const despues = await servicio.listarMetodosPago({ actor: PASAJERO });
  assert.equal(despues.metodos.some((item) => item.predeterminado), false);
});

test('el dueño cambia el alias y un tercero no puede verlo ni modificarlo', async () => {
  const { servicio, reloj } = armar();
  const metodo = await registrar(servicio, reloj, { alias: 'Personal' });

  const { metodo: actualizado } = await servicio.actualizarMetodoPago({
    actor: PASAJERO,
    metodoId: metodo.id,
    datos: { alias: '  Viajes  ' },
  });
  assert.equal(actualizado.alias, 'Viajes');
  assert.equal(actualizado.id, metodo.id);

  const ajeno = await servicio.listarMetodosPago({ actor: OTRO_PASAJERO });
  assert.deepEqual(ajeno, { metodos: [] });

  for (const operacion of [
    () => servicio.actualizarMetodoPago({
      actor: OTRO_PASAJERO, metodoId: metodo.id, datos: { alias: 'Robado' },
    }),
    () => servicio.actualizarMetodoPago({
      actor: OTRO_PASAJERO, metodoId: metodo.id, datos: { predeterminado: true },
    }),
    () => servicio.eliminarMetodoPago({ actor: OTRO_PASAJERO, metodoId: metodo.id }),
  ]) {
    await assert.rejects(operacion, codigoEsperado('METODO_PAGO_AJENO', 403));
  }

  const sigue = await servicio.listarMetodosPago({ actor: PASAJERO });
  assert.equal(sigue.metodos.length, 1);
  assert.equal(sigue.metodos[0].alias, 'Viajes');
});

test('una actualización exige al menos un campo y valida el alias', async () => {
  const { servicio, reloj } = armar();
  const metodo = await registrar(servicio, reloj);

  await assert.rejects(
    () => servicio.actualizarMetodoPago({
      actor: PASAJERO, metodoId: metodo.id, datos: {},
    }),
    codigoEsperado('METODO_PAGO_INVALIDO', 400),
  );
  await assert.rejects(
    () => servicio.actualizarMetodoPago({
      actor: PASAJERO, metodoId: metodo.id, datos: { alias: '' },
    }),
    codigoEsperado('METODO_PAGO_INVALIDO', 400),
  );
  await assert.rejects(
    () => servicio.actualizarMetodoPago({
      actor: PASAJERO, metodoId: metodo.id, datos: { predeterminado: 'si' },
    }),
    codigoEsperado('METODO_PAGO_INVALIDO', 400),
  );
});

test('el borrado es lógico y deja la fila referenciable por identificador', async () => {
  const { servicio, repositorioMetodosPago, reloj } = armar();
  const metodo = await registrar(servicio, reloj);

  await servicio.eliminarMetodoPago({ actor: PASAJERO, metodoId: metodo.id });

  const eliminado = await repositorioMetodosPago.buscarPorId(metodo.id);
  assert.ok(eliminado, 'la fila no se borra físicamente');
  assert.equal(eliminado.estado, 'eliminado');
  assert.equal(eliminado.predeterminado, false);
  assert.equal(eliminado.id, metodo.id);

  const { metodos } = await servicio.listarMetodosPago({ actor: PASAJERO });
  assert.deepEqual(metodos, []);

  for (const operacion of [
    () => servicio.actualizarMetodoPago({
      actor: PASAJERO, metodoId: metodo.id, datos: { alias: 'Tarde' },
    }),
    () => servicio.eliminarMetodoPago({ actor: PASAJERO, metodoId: metodo.id }),
  ]) {
    await assert.rejects(operacion, codigoEsperado('METODO_PAGO_NO_ENCONTRADO', 404));
  }

  const inexistente = '00000000-0000-4000-8000-000000000000';
  await assert.rejects(
    () => servicio.actualizarMetodoPago({
      actor: PASAJERO, metodoId: inexistente, datos: { alias: 'Nada' },
    }),
    codigoEsperado('METODO_PAGO_NO_ENCONTRADO', 404),
  );
});

test('los medios de pago exigen el rol de pasajero en el dominio', async () => {
  const { servicio, reloj } = armar();
  const metodo = await registrar(servicio, reloj);

  for (const actor of [CHOFER, ADMINISTRADOR]) {
    await assert.rejects(
      () => servicio.registrarMetodoPago({
        actor, datos: { token: 'tok_visa_4242' },
      }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      `${actor.rol} alta`,
    );
    await assert.rejects(
      () => servicio.listarMetodosPago({ actor }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      `${actor.rol} listado`,
    );
    await assert.rejects(
      () => servicio.actualizarMetodoPago({
        actor, metodoId: metodo.id, datos: { alias: 'Otro' },
      }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      `${actor.rol} actualización`,
    );
    await assert.rejects(
      () => servicio.eliminarMetodoPago({ actor, metodoId: metodo.id }),
      codigoEsperado('ROL_INSUFICIENTE', 403),
      `${actor.rol} borrado`,
    );
  }
});

test('sin repositorio o tokenizador de pagos las operaciones responden 503', async () => {
  const { servicio } = armar({ conMediosDePago: false });

  for (const operacion of [
    () => servicio.registrarMetodoPago({
      actor: PASAJERO, datos: { token: 'tok_visa_4242' },
    }),
    () => servicio.listarMetodosPago({ actor: PASAJERO }),
  ]) {
    await assert.rejects(operacion, codigoEsperado('TARIFA_NO_DISPONIBLE', 503));
  }
});
