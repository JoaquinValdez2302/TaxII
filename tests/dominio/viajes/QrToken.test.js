import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosViajes } from '../../../src/dominio/viajes/servicio.js';
import {
  generarTokenQr, hashearTokenQr, qrTokenValido,
} from '../../../src/dominio/viajes/valores.js';
import { crearRepositorioViajesMemoria } from '../../../src/infra/memoria/viajes/repositorioViajesMemoria.js';
import { crearBusEventosMemoria } from '../../../src/infra/viajes/busEventosMemoria.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Origen' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Destino' };

function relojControlable(inicio = new Date('2026-11-08T12:00:00.000Z')) {
  let actual = inicio;
  return {
    ahora: () => actual,
    avanzar: (ms) => {
      actual = new Date(actual.getTime() + ms);
      return actual;
    },
  };
}

function armar({ ttlQrMs, intentosCodigoMaximos = 5 } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioViajesMemoria();
  const busEventos = crearBusEventosMemoria();

  const cliente = { id: randomUUID(), rol: 'pasajero' };
  const conductor = { id: randomUUID(), rol: 'chofer' };
  const solicitudId = randomUUID();

  const servicioDespacho = {
    async obtenerAsignacion({ solicitudId: pedido }) {
      if (pedido !== solicitudId) return null;
      return {
        solicitudId,
        clienteUsuarioId: cliente.id,
        conductorUsuarioId: conductor.id,
        vehiculoId: randomUUID(),
        origen: ORIGEN,
        destino: DESTINO,
        estimacion: { distanciaMetros: 2_100, duracionSegundos: 420 },
      };
    },
    async reabrirSolicitud() { return null; },
    async completarSolicitud() { return null; },
    async cancelarSolicitudDesdeViaje() { return null; },
  };
  const servicioConductores = {
    async liberar() { return true; },
    async obtenerCapacidadVehiculo() { return 4; },
  };

  const configuracion = {
    graciaCancelacionMs: 120_000,
    intentosCodigoMaximos,
    compartidoDesvioMaximoM: 2_000,
    compartidoDemoraMaximaS: 600,
    ...(ttlQrMs === undefined ? {} : { ttlQrMs }),
  };

  const casos = crearCasosViajes({
    repositorio,
    servicioDespacho,
    servicioConductores,
    servicioTarifas: {},
    servicioMapas: null,
    busEventos,
    reloj,
    configuracion,
  });

  return { casos, repositorio, reloj, cliente, conductor, solicitudId };
}

async function viajeCreado(contexto) {
  const { viaje } = await contexto.casos.crearViaje({
    actor: contexto.conductor,
    datos: { solicitudId: contexto.solicitudId },
  });
  return viaje;
}

async function hastaArribado(contexto) {
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  return viaje;
}

test('RF-8.3: el token QR tiene entropía alta, formato base64url y hash SHA-256', () => {
  const primero = generarTokenQr();
  const segundo = generarTokenQr();

  assert.equal(typeof primero, 'string');
  assert.match(primero, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(primero, segundo, 'tokens sucesivos no deben coincidir');
  assert.equal(qrTokenValido(primero), primero);

  const hash = hashearTokenQr(primero);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, primero);
  assert.ok(!hash.includes(primero));
});

test('RF-8.3: sólo el pasajero principal puede emitir el token QR', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.emitirTokenQr({ actor: contexto.conductor, viajeId: viaje.id }),
    (error) => error.codigo === 'USUARIO_NO_ES_CLIENTE' && error.estadoHttp === 403,
  );

  await assert.rejects(
    () => contexto.casos.emitirTokenQr({
      actor: { id: randomUUID(), rol: 'pasajero' }, viajeId: viaje.id,
    }),
    (error) => error.codigo === 'VIAJE_AJENO' && error.estadoHttp === 403,
  );
});

test('RF-8.3: la emisión devuelve el token una única vez y con expiración', async () => {
  const contexto = armar({ ttlQrMs: 60_000 });
  const viaje = await viajeCreado(contexto);
  const emitidoEn = contexto.reloj.ahora();

  const emision = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  assert.equal(emision.viajeId, viaje.id);
  assert.ok(emision.tokenId);
  assert.match(emision.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Date(emision.expiraEn).getTime(), emitidoEn.getTime() + 60_000);

  // El token no aparece en ninguna lectura posterior del viaje.
  const consulta = await contexto.casos.obtenerViaje({ actor: contexto.cliente, viajeId: viaje.id });
  assert.ok(!JSON.stringify(consulta).includes(emision.token));
});

test('RF-8.3: cada emisión invalida el token anterior del viaje', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const primera = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const segunda = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.notEqual(primera.token, segunda.token);
  assert.notEqual(primera.tokenId, segunda.tokenId);

  const ahora = contexto.reloj.ahora();
  const viejo = await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(primera.token), ahora,
  });
  const nuevo = await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(segunda.token), ahora,
  });
  assert.equal(viejo, false, 'la emisión nueva deja inservible la anterior');
  assert.equal(nuevo, true);
});

test('RF-8.3: el token se consume una sola vez', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  const emision = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const hash = hashearTokenQr(emision.token);
  const ahora = contexto.reloj.ahora();

  assert.equal(await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hash, ahora,
  }), true);
  assert.equal(await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hash, ahora,
  }), false, 'el segundo consumo no encuentra token vigente');
});

test('RF-8.3: el token vencido no se consume', async () => {
  const contexto = armar({ ttlQrMs: 1_000 });
  const viaje = await viajeCreado(contexto);
  const emision = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  contexto.reloj.avanzar(1_001);
  const consumido = await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(emision.token),
    ahora: contexto.reloj.ahora(),
  });
  assert.equal(consumido, false);
});

test('RF-8.3: sin configuración, el token expira a los 5 minutos', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const vigente = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  contexto.reloj.avanzar(299_999);
  assert.equal(await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(vigente.token),
    ahora: contexto.reloj.ahora(),
  }), true);

  const vencido = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  contexto.reloj.avanzar(300_000);
  assert.equal(await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(vencido.token),
    ahora: contexto.reloj.ahora(),
  }), false);
});

test('RF-8.3: emitir el token sólo se admite en asignado o arribado', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  // En asignado está permitido.
  await contexto.casos.emitirTokenQr({ actor: contexto.cliente, viajeId: viaje.id });

  // En arribado también.
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  await contexto.casos.emitirTokenQr({ actor: contexto.cliente, viajeId: viaje.id });

  // Con el viaje en curso, no.
  const { codigoVerificacion } = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion },
  });
  await assert.rejects(
    () => contexto.casos.emitirTokenQr({ actor: contexto.cliente, viajeId: viaje.id }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA' && error.estadoHttp === 409,
  );
});

test('RF-8.3: iniciar con el token QR válido arranca el viaje sin código emitido', async () => {
  const contexto = armar();
  const viaje = await hastaArribado(contexto);
  const emision = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  const { viaje: iniciado } = await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { qrToken: emision.token },
  });

  assert.equal(iniciado.estado, 'en_curso');
  assert.ok(iniciado.iniciadoEn);
  assert.equal(iniciado.codigoEmitido, false, 'el QR no exige ni consume el código');
});

test('RF-8.3: un token QR usado, vencido o inexistente responde QR_NO_VALIDO', async () => {
  const usado = armar();
  const viajeUsado = await hastaArribado(usado);
  const emision = await usado.casos.emitirTokenQr({
    actor: usado.cliente, viajeId: viajeUsado.id,
  });
  // Simula el consumo previo del mismo token (por ejemplo, otro escaneo).
  await usado.repositorio.consumirTokenQr({
    viajeId: viajeUsado.id, tokenHash: hashearTokenQr(emision.token),
    ahora: usado.reloj.ahora(),
  });
  await assert.rejects(
    () => usado.casos.iniciarViaje({
      actor: usado.conductor, viajeId: viajeUsado.id, datos: { qrToken: emision.token },
    }),
    (error) => error.codigo === 'QR_NO_VALIDO' && error.estadoHttp === 400,
  );

  const vencido = armar({ ttlQrMs: 1_000 });
  const viajeVencido = await hastaArribado(vencido);
  const emisionVencida = await vencido.casos.emitirTokenQr({
    actor: vencido.cliente, viajeId: viajeVencido.id,
  });
  vencido.reloj.avanzar(1_001);
  await assert.rejects(
    () => vencido.casos.iniciarViaje({
      actor: vencido.conductor, viajeId: viajeVencido.id, datos: { qrToken: emisionVencida.token },
    }),
    (error) => error.codigo === 'QR_NO_VALIDO' && error.estadoHttp === 400,
  );

  const inexistente = armar();
  const viajeSinToken = await hastaArribado(inexistente);
  await assert.rejects(
    () => inexistente.casos.iniciarViaje({
      actor: inexistente.conductor, viajeId: viajeSinToken.id, datos: { qrToken: generarTokenQr() },
    }),
    (error) => error.codigo === 'QR_NO_VALIDO' && error.estadoHttp === 400,
  );
});

test('RF-8.3: un token QR mal formado se rechaza en el dominio', async () => {
  const contexto = armar();
  const viaje = await hastaArribado(contexto);

  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { qrToken: 'corto' },
    }),
    (error) => error.codigo === 'DATO_VIAJE_INVALIDO' && error.estadoHttp === 400,
  );
});

test('RF-8.3: el token QR no suma intentos del código', async () => {
  const contexto = armar({ intentosCodigoMaximos: 3 });
  const viaje = await hastaArribado(contexto);
  const emision = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const incorrecto = emision.codigoVerificacion === '000000' ? '111111' : '000000';
  for (let intento = 0; intento < 2; intento += 1) {
    await assert.rejects(
      () => contexto.casos.iniciarViaje({
        actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion: incorrecto },
      }),
      (error) => error.codigo === 'CODIGO_VERIFICACION_INVALIDO',
    );
  }

  const token = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const { viaje: iniciado } = await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { qrToken: token.token },
  });
  assert.equal(iniciado.estado, 'en_curso', 'dos intentos fallidos no bloquean al token QR');

  const { transiciones } = await contexto.casos.listarTransiciones({
    actor: { id: randomUUID(), rol: 'operador' },
    viajeId: viaje.id,
  });
  assert.equal(
    transiciones.filter((transicion) => transicion.tipo === 'intento_fallido').length,
    2,
    'el QR no registró un tercer intento fallido',
  );
});

test('RF-8.3: el bloqueo del código también bloquea el QR, sin consumir el token', async () => {
  const contexto = armar({ intentosCodigoMaximos: 2 });
  const viaje = await hastaArribado(contexto);
  const emision = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const incorrecto = emision.codigoVerificacion === '000000' ? '111111' : '000000';
  for (let intento = 0; intento < 2; intento += 1) {
    await assert.rejects(
      () => contexto.casos.iniciarViaje({
        actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion: incorrecto },
      }),
    );
  }

  const token = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { qrToken: token.token },
    }),
    (error) => error.codigo === 'INICIO_BLOQUEADO' && error.estadoHttp === 409,
  );

  // El rechazo ocurre antes del consumo: el token sigue vigente para después del desbloqueo.
  assert.equal(await contexto.repositorio.consumirTokenQr({
    viajeId: viaje.id, tokenHash: hashearTokenQr(token.token),
    ahora: contexto.reloj.ahora(),
  }), true);
});

test('RF-8.3: emitir un token QR no registra transición ni toca el código', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  const { transiciones } = await contexto.casos.listarTransiciones({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.deepEqual(transiciones.map((transicion) => transicion.tipo), [
    'viaje_creado', 'codigo_emitido',
  ], 'la emisión del QR es auxiliar: no hay transición nueva');

  const { viaje: visto } = await contexto.casos.obtenerViaje({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.equal(visto.codigoEmitido, true, 'el QR no altera el estado del código');
});
