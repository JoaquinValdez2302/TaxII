import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosViajes } from '../../../src/dominio/viajes/servicio.js';
import { PasajeroViaje, Viaje } from '../../../src/dominio/viajes/modelos.js';
import { crearRepositorioViajesMemoria } from '../../../src/infra/memoria/viajes/repositorioViajesMemoria.js';

const AHORA = new Date('2026-11-20T12:00:00.000Z');
const OPERADOR = Object.freeze({ id: 'operador-de-prueba', rol: 'operador' });
const PUNTO = Object.freeze({ latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' });
const OTRO_PUNTO = Object.freeze({ latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' });

function crearContexto() {
  const repositorio = crearRepositorioViajesMemoria();
  const casos = crearCasosViajes({
    repositorio,
    servicioDespacho: {},
    servicioConductores: {},
    servicioTarifas: {},
    servicioMapas: {},
    busEventos: { publicar() {}, suscribir: () => () => {} },
    reloj: { ahora: () => AHORA },
    configuracion: {
      graciaCancelacionMs: 0,
      intentosCodigoMaximos: 5,
      compartidoDesvioMaximoM: 2000,
      compartidoDemoraMaximaS: 600,
    },
  });
  return { casos, repositorio };
}

let secuencia = 0;

async function sembrarViaje(repositorio, overrides = {}) {
  secuencia += 1;
  const creadoEn = overrides.creadoEn ?? new Date('2026-01-01T10:00:00.000Z');
  const viaje = new Viaje({
    id: overrides.id ?? randomUUID(),
    solicitudId: overrides.solicitudId ?? randomUUID(),
    clienteUsuarioId: overrides.clienteUsuarioId ?? `cliente-${secuencia}`,
    conductorUsuarioId: overrides.conductorUsuarioId ?? `conductor-${secuencia}`,
    vehiculoId: randomUUID(),
    origen: PUNTO,
    destino: OTRO_PUNTO,
    estado: overrides.estado ?? 'asignado',
    estimacion: { distanciaMetros: 3200, duracionSegundos: 720 },
    recorrido: null,
    capacidadPasajeros: 4,
    arribadoEn: null,
    iniciadoEn: null,
    finalizadoEn: null,
    canceladoEn: null,
    canceladoPor: null,
    motivoCancelacion: null,
    cargoCancelacion: null,
    codigoEmitido: false,
    intentosCodigo: 0,
    inicioBloqueado: false,
    creadoEn,
    actualizadoEn: creadoEn,
  });
  await repositorio.crear(viaje);
  return viaje;
}

async function incorporarAcompanante(repositorio, { viajeId, clienteUsuarioId, creadoEn }) {
  const pasajero = new PasajeroViaje({
    id: randomUUID(),
    viajeId,
    clienteUsuarioId,
    origen: OTRO_PUNTO,
    destino: PUNTO,
    estado: 'activo',
    desvioMetros: 0,
    demoraSegundos: 0,
    precio: {
      importe: 100,
      moneda: 'ARS',
      origen: 'tarifas-simulado',
      reglaReparto: 'partes_iguales',
      detalle: {},
    },
    incorporadoEn: creadoEn,
    creadoEn,
    actualizadoEn: creadoEn,
  });
  const resultado = await repositorio.incorporarPasajero({
    viajeId,
    pasajero,
    capacidadMaxima: 4,
  });
  assert.ok(resultado.pasajero, `no se pudo incorporar al acompañante: ${resultado.motivo}`);
  return resultado.pasajero;
}

test('el panel de operación exige rol operador o administrador fuera de HTTP', async () => {
  const { casos } = crearContexto();

  for (const rol of ['pasajero', 'chofer']) {
    await assert.rejects(
      casos.listarViajesOperacion({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }
});

test('por defecto lista sólo los viajes activos en la vista pública del viaje', async () => {
  const { casos, repositorio } = crearContexto();
  const asignado = await sembrarViaje(repositorio, { estado: 'asignado' });
  await sembrarViaje(repositorio, { estado: 'arribado' });
  await sembrarViaje(repositorio, { estado: 'en_curso' });
  await sembrarViaje(repositorio, { estado: 'finalizado' });
  await sembrarViaje(repositorio, { estado: 'cancelado' });

  const resultado = await casos.listarViajesOperacion({ actor: OPERADOR });

  assert.equal(resultado.total, 3);
  assert.equal(resultado.siguienteCursor, null);
  assert.deepEqual(
    resultado.viajes.map((viaje) => viaje.estado).sort(),
    ['arribado', 'asignado', 'en_curso'],
  );

  const item = resultado.viajes.find((viaje) => viaje.id === asignado.id);
  assert.deepEqual(Object.keys(item).sort(), Object.keys(asignado.aPublico()).sort());
  assert.equal('codigoHash' in item, false);
  assert.equal(item.codigoEmitido, false);
  assert.equal(JSON.stringify(resultado).includes('hash'), false);
});

test('cada valor de estado filtra lo que corresponde', async () => {
  const { casos, repositorio } = crearContexto();
  await sembrarViaje(repositorio, { estado: 'asignado' });
  await sembrarViaje(repositorio, { estado: 'arribado' });
  await sembrarViaje(repositorio, { estado: 'en_curso' });
  await sembrarViaje(repositorio, { estado: 'finalizado' });
  await sembrarViaje(repositorio, { estado: 'cancelado' });

  const activos = await casos.listarViajesOperacion({ actor: OPERADOR, estado: 'activo' });
  assert.equal(activos.total, 3);
  assert.equal(activos.viajes.every((viaje) => ['asignado', 'arribado', 'en_curso']
    .includes(viaje.estado)), true);

  const finalizados = await casos.listarViajesOperacion({ actor: OPERADOR, estado: 'finalizado' });
  assert.equal(finalizados.total, 1);
  assert.equal(finalizados.viajes[0].estado, 'finalizado');

  const cancelados = await casos.listarViajesOperacion({ actor: OPERADOR, estado: 'cancelado' });
  assert.equal(cancelados.total, 1);
  assert.equal(cancelados.viajes[0].estado, 'cancelado');

  const todos = await casos.listarViajesOperacion({ actor: OPERADOR, estado: 'todos' });
  assert.equal(todos.total, 5);
  assert.equal(todos.viajes.length, 5);

  const administrador = await casos.listarViajesOperacion({
    actor: { id: 'admin-de-prueba', rol: 'administrador' }, estado: 'todos',
  });
  assert.equal(administrador.total, 5);

  await assert.rejects(
    casos.listarViajesOperacion({ actor: OPERADOR, estado: 'en_curso' }),
    (error) => error.codigo === 'DATOS_INVALIDOS' && error.estadoHttp === 400,
  );
});

test('ordena por creadoEn DESC con el id como desempate estable', async () => {
  const { casos, repositorio } = crearContexto();
  const mismoInstante = new Date('2026-02-01T10:00:00.000Z');
  const antiguo = await sembrarViaje(repositorio, {
    id: '00000000-0000-4000-8000-000000000001',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    estado: 'asignado',
  });
  const primero = await sembrarViaje(repositorio, {
    id: '00000000-0000-4000-8000-000000000002',
    creadoEn: mismoInstante,
    estado: 'asignado',
  });
  const segundo = await sembrarViaje(repositorio, {
    id: '00000000-0000-4000-8000-000000000003',
    creadoEn: mismoInstante,
    estado: 'arribado',
  });
  // Acepta también fechas en texto, como las que produce un JSON ya serializado.
  const reciente = await sembrarViaje(repositorio, {
    id: '00000000-0000-4000-8000-000000000004',
    creadoEn: '2026-03-01T10:00:00.000Z',
    estado: 'en_curso',
  });

  const { viajes } = await casos.listarViajesOperacion({ actor: OPERADOR, estado: 'todos' });

  assert.deepEqual(
    viajes.map((viaje) => viaje.id),
    [reciente.id, segundo.id, primero.id, antiguo.id],
  );
});

test('pagina por desplazamiento e informa el total fuera de la página', async () => {
  const { casos, repositorio } = crearContexto();
  const creados = [];
  for (let indice = 0; indice < 5; indice += 1) {
    creados.push(await sembrarViaje(repositorio, {
      creadoEn: new Date(`2026-01-0${indice + 1}T10:00:00.000Z`),
      estado: 'asignado',
    }));
  }
  const esperados = [...creados].reverse().map((viaje) => viaje.id);

  const primera = await casos.listarViajesOperacion({ actor: OPERADOR, limite: 2 });
  assert.equal(primera.viajes.length, 2);
  assert.equal(primera.total, 5);
  assert.equal(primera.siguienteCursor, '2');
  assert.deepEqual(primera.viajes.map((viaje) => viaje.id), esperados.slice(0, 2));

  const segunda = await casos.listarViajesOperacion({
    actor: OPERADOR, limite: 2, cursor: primera.siguienteCursor,
  });
  assert.equal(segunda.total, 5);
  assert.equal(segunda.siguienteCursor, '4');
  assert.deepEqual(segunda.viajes.map((viaje) => viaje.id), esperados.slice(2, 4));

  const tercera = await casos.listarViajesOperacion({
    actor: OPERADOR, limite: 2, cursor: segunda.siguienteCursor,
  });
  assert.equal(tercera.total, 5);
  assert.equal(tercera.siguienteCursor, null);
  assert.deepEqual(tercera.viajes.map((viaje) => viaje.id), esperados.slice(4));

  const fueraDeRango = await casos.listarViajesOperacion({ actor: OPERADOR, cursor: '10' });
  assert.deepEqual(fueraDeRango.viajes, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
  assert.equal(fueraDeRango.total, 5);

  const porDefecto = await casos.listarViajesOperacion({ actor: OPERADOR });
  assert.equal(porDefecto.viajes.length, 5);
});

test('el límite por defecto es 20 y el máximo 100', async () => {
  const { casos, repositorio } = crearContexto();
  for (let indice = 0; indice < 21; indice += 1) {
    await sembrarViaje(repositorio, {
      creadoEn: new Date(2026, 0, 1, 10, indice),
      estado: 'asignado',
    });
  }

  const primera = await casos.listarViajesOperacion({ actor: OPERADOR });
  assert.equal(primera.viajes.length, 20);
  assert.equal(primera.total, 21);
  assert.equal(primera.siguienteCursor, '20');

  const conMaximo = await casos.listarViajesOperacion({ actor: OPERADOR, limite: 100 });
  assert.equal(conMaximo.viajes.length, 21);
  assert.equal(conMaximo.siguienteCursor, null);
});

test('rechaza cursores y límites inválidos con el código del contrato', async () => {
  const { casos } = crearContexto();

  for (const cursor of ['no-es-un-numero', '-1', '1.5', '']) {
    await assert.rejects(
      casos.listarViajesOperacion({ actor: OPERADOR, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
      `cursor ${cursor}`,
    );
  }

  for (const limite of [0, 101, 2.5]) {
    await assert.rejects(
      casos.listarViajesOperacion({ actor: OPERADOR, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
      `límite ${limite}`,
    );
  }
});

test('clienteUsuarioId alcanza al pasajero principal y a los acompañantes', async () => {
  const { casos, repositorio } = crearContexto();
  const creadoEn = new Date('2026-01-01T10:00:00.000Z');
  const viajeCompartido = await sembrarViaje(repositorio, {
    clienteUsuarioId: 'cliente-principal',
    conductorUsuarioId: 'conductor-uno',
    creadoEn,
    estado: 'asignado',
  });
  await incorporarAcompanante(repositorio, {
    viajeId: viajeCompartido.id,
    clienteUsuarioId: 'cliente-acompanante',
    creadoEn,
  });
  const viajeAjeno = await sembrarViaje(repositorio, {
    clienteUsuarioId: 'cliente-tercero',
    conductorUsuarioId: 'conductor-dos',
    creadoEn: new Date('2026-01-02T10:00:00.000Z'),
    estado: 'en_curso',
  });

  const principal = await casos.listarViajesOperacion({
    actor: OPERADOR, clienteUsuarioId: 'cliente-principal',
  });
  assert.equal(principal.total, 1);
  assert.equal(principal.viajes[0].id, viajeCompartido.id);

  const acompanante = await casos.listarViajesOperacion({
    actor: OPERADOR, clienteUsuarioId: 'cliente-acompanante',
  });
  assert.equal(acompanante.total, 1);
  assert.equal(acompanante.viajes[0].id, viajeCompartido.id);

  const porConductor = await casos.listarViajesOperacion({
    actor: OPERADOR, conductorUsuarioId: 'conductor-dos',
  });
  assert.equal(porConductor.total, 1);
  assert.equal(porConductor.viajes[0].id, viajeAjeno.id);

  const sinCoincidencias = await casos.listarViajesOperacion({
    actor: OPERADOR, clienteUsuarioId: 'cliente-inexistente',
  });
  assert.deepEqual(sinCoincidencias.viajes, []);
  assert.equal(sinCoincidencias.total, 0);
});
