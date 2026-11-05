import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosUbicacion } from '../../../src/dominio/ubicacion/servicio.js';
import { Posicion } from '../../../src/dominio/ubicacion/modelos.js';
import { codificarGeohash } from '../../../src/dominio/ubicacion/valores.js';
import { crearRepositorioUbicacionesMemoria } from '../../../src/infra/memoria/ubicacion/repositorioUbicacionesMemoria.js';

const CONFIGURACION = Object.freeze({
  ttlMs: 30_000,
  radioBusquedaM: 3_000,
  retencionDias: 7,
  geohashPrecision: 6,
});

const BASE = { latitud: -34.6037, longitud: -58.3816 };

function relojControlable(inicio) {
  let tiempo = new Date(inicio ?? '2026-11-05T12:00:00.000Z');
  return {
    ahora: () => new Date(tiempo.getTime()),
    avanzar: (ms) => { tiempo = new Date(tiempo.getTime() + ms); },
  };
}

function actores() {
  return {
    chofer: { id: randomUUID(), rol: 'chofer' },
    otroChofer: { id: randomUUID(), rol: 'chofer' },
    pasajero: { id: randomUUID(), rol: 'pasajero' },
    operador: { id: randomUUID(), rol: 'operador' },
    administrador: { id: randomUUID(), rol: 'administrador' },
  };
}

function crearContexto({ conectado = true, elegible = true } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioUbicacionesMemoria();
  const servicioConductores = {
    async consultarEstadoOperativo() {
      return { usuarioId: 'x', estadoOperativo: conectado ? 'disponible' : 'desconectado', vehiculoActivoId: null };
    },
    async evaluarCandidato() {
      return elegible
        ? { elegible: true, vehiculoId: randomUUID(), tipo: 'auto', plazas: 4, accesible: false }
        : { elegible: false, motivo: 'CONDUCTOR_NO_DISPONIBLE' };
    },
  };
  const servicioMapas = {
    async geocodificar({ direccion }) {
      return direccion ? { direccionNormalizada: direccion.toLowerCase(), latitud: 1, longitud: 2 } : null;
    },
    async estimarRuta({ origen, destino }) {
      const distancia = Math.abs(destino.latitud - origen.latitud) * 111_000;
      return { distanciaMetros: Math.round(distancia), duracionSegundos: Math.max(1, Math.round(distancia / 6.94)) };
    },
  };
  const casos = crearCasosUbicacion({
    repositorio, servicioConductores, servicioMapas, reloj, configuracion: CONFIGURACION,
  });
  return { casos, repositorio, reloj };
}

function datosPosicion({ registradaEn } = {}) {
  return {
    latitud: BASE.latitud,
    longitud: BASE.longitud,
    exactitudMetros: 5,
    rumbo: 90,
    registradaEn,
  };
}

test('sólo un conductor puede reportar posición', async () => {
  const { casos } = crearContexto();
  const actores2 = actores();
  await assert.rejects(
    () => casos.registrarPosicion({ actor: actores2.pasajero, datos: datosPosicion() }),
    (error) => error.codigo === 'USUARIO_NO_ES_CONDUCTOR',
  );
});

test('un conductor desconectado no puede reportar posición', async () => {
  const { casos } = crearContexto({ conectado: false });
  await assert.rejects(
    () => casos.registrarPosicion({ actor: actores().chofer, datos: datosPosicion() }),
    (error) => error.codigo === 'CONDUCTOR_NO_CONECTADO',
  );
});

test('registrar posición la deja vigente y sin exponer el geohash', async () => {
  const { casos } = crearContexto();
  const actor = actores().chofer;
  const resultado = await casos.registrarPosicion({ actor, datos: datosPosicion() });
  assert.equal(resultado.posicion.conductorUsuarioId, actor.id);
  assert.equal(resultado.posicion.latitud, BASE.latitud);
  assert.equal('geohash' in resultado.posicion, false);
});

test('una posición más antigua que la vigente se rechaza como fuera de orden', async () => {
  const { casos, reloj } = crearContexto();
  const actor = actores().chofer;
  await casos.registrarPosicion({ actor, datos: datosPosicion() });
  reloj.avanzar(1_000);
  await casos.registrarPosicion({ actor, datos: datosPosicion({ registradaEn: reloj.ahora().toISOString() }) });
  await assert.rejects(
    () => casos.registrarPosicion({
      actor,
      datos: datosPosicion({ registradaEn: '2026-11-05T11:00:00.000Z' }),
    }),
    (error) => error.codigo === 'POSICION_ANTIGUA',
  );
});

test('una marca temporal muy futura se rechaza', async () => {
  const { casos } = crearContexto();
  await assert.rejects(
    () => casos.registrarPosicion({
      actor: actores().chofer,
      datos: datosPosicion({ registradaEn: '2026-11-05T12:05:00.000Z' }),
    }),
    (error) => error.codigo === 'MARCA_TEMPORAL_INVALIDA',
  );
});

test('la posición propia es visible para el conductor y operadores; ajena no', async () => {
  const { casos, repositorio } = crearContexto();
  const actores2 = actores();
  const posicion = new Posicion({
    conductorUsuarioId: actores2.chofer.id,
    latitud: BASE.latitud,
    longitud: BASE.longitud,
    geohash: codificarGeohash(BASE.latitud, BASE.longitud, 6),
    registradaEn: new Date(),
    recibidaEn: new Date(),
  });
  await repositorio.guardarPosicion(posicion);

  const propia = await casos.obtenerPosicionVigente({
    actor: actores2.chofer, usuarioId: actores2.chofer.id,
  });
  assert.equal(propia.posicion.conductorUsuarioId, actores2.chofer.id);

  const comoOperador = await casos.obtenerPosicionVigente({
    actor: actores2.operador, usuarioId: actores2.chofer.id,
  });
  assert.equal(comoOperador.posicion.conductorUsuarioId, actores2.chofer.id);

  await assert.rejects(
    () => casos.obtenerPosicionVigente({ actor: actores2.pasajero, usuarioId: actores2.chofer.id }),
    (error) => error.codigo === 'UBICACION_AJENA',
  );

  await assert.rejects(
    () => casos.obtenerPosicionVigente({ actor: actores2.administrador, usuarioId: randomUUID() }),
    (error) => error.codigo === 'POSICION_NO_REGISTRADA',
  );
});

test('buscarCercanos filtra por radio, TTL y elegibilidad y no expone coordenadas', async () => {
  const { casos, repositorio, reloj } = crearContexto();
  const ahora = reloj.ahora();
  const posiciones = [
    new Posicion({
      conductorUsuarioId: randomUUID(), latitud: BASE.latitud, longitud: BASE.longitud,
      geohash: codificarGeohash(BASE.latitud, BASE.longitud, 6),
      registradaEn: ahora, recibidaEn: ahora,
    }),
    new Posicion({
      conductorUsuarioId: randomUUID(), latitud: BASE.latitud + 0.02, longitud: BASE.longitud,
      geohash: codificarGeohash(BASE.latitud + 0.02, BASE.longitud, 6),
      registradaEn: ahora, recibidaEn: ahora,
    }),
    new Posicion({
      conductorUsuarioId: randomUUID(), latitud: BASE.latitud, longitud: BASE.longitud,
      geohash: codificarGeohash(BASE.latitud, BASE.longitud, 6),
      registradaEn: new Date(ahora.getTime() - 60_000),
      recibidaEn: new Date(ahora.getTime() - 60_000),
    }),
  ];
  for (const posicion of posiciones) {
    await repositorio.guardarPosicion(posicion);
  }

  const resultado = await casos.buscarCercanos({
    origen: BASE, radio: 1_000, tipoVehiculo: 'auto',
  });
  assert.equal(resultado.candidatos.length, 1);
  assert.equal(resultado.candidatos[0].conductorUsuarioId, posiciones[0].conductorUsuarioId);
  assert.equal('latitud' in resultado.candidatos[0], false);
  assert.equal('longitud' in resultado.candidatos[0], false);
  assert.ok(resultado.candidatos[0].distanciaMetros >= 0);
  assert.ok(resultado.candidatos[0].etaSegundos >= 1);
});

test('buscarCercanos excluye conductores no elegibles según M3', async () => {
  const { casos, repositorio } = crearContexto({ elegible: false });
  const ahora = new Date();
  await repositorio.guardarPosicion(new Posicion({
    conductorUsuarioId: randomUUID(), latitud: BASE.latitud, longitud: BASE.longitud,
    geohash: codificarGeohash(BASE.latitud, BASE.longitud, 6),
    registradaEn: ahora, recibidaEn: ahora,
  }));
  const resultado = await casos.buscarCercanos({
    origen: BASE, radio: 1_000, tipoVehiculo: 'auto',
  });
  assert.equal(resultado.candidatos.length, 0);
});

test('estimarEta delega en el servicio de mapas y geocodificar resuelve direcciones', async () => {
  const { casos } = crearContexto();
  const eta = await casos.estimarEta({
    origen: BASE,
    destino: { latitud: BASE.latitud - 0.01, longitud: BASE.longitud },
  });
  assert.ok(eta.distanciaMetros > 0);
  assert.ok(eta.duracionSegundos > 0);

  const geocodificado = await casos.geocodificar({ direccion: 'Obelisco' });
  assert.equal(geocodificado.direccionNormalizada, 'obelisco');
  assert.equal(geocodificado.latitud, 1);

  await assert.rejects(
    () => casos.geocodificar({ direccion: '' }),
    (error) => error.codigo === 'DIRECCION_NO_GEOCODIFICABLE',
  );
});
