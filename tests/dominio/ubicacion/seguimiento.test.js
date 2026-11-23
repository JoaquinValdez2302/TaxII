import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosUbicacion } from '../../../src/dominio/ubicacion/servicio.js';
import { crearRepositorioUbicacionesMemoria } from '../../../src/infra/memoria/ubicacion/repositorioUbicacionesMemoria.js';

/**
 * Seguimiento en vivo de la posición, lado M4 (ADR 8, decisión 5).
 *
 * M4 no sabe qué es un viaje: cada posición guardada se avisa por el puerto `ServicioViajes`
 * y es M6, del otro lado, quien decide si a alguien le importa. Lo que se fija acá es el
 * contrato de ese aviso y, sobre todo, que el aviso no pueda voltear el reporte de posición,
 * que es el dato operativo del que depende el despacho.
 */

const CONFIGURACION = Object.freeze({
  ttlMs: 30_000,
  radioBusquedaM: 3_000,
  retencionDias: 7,
  geohashPrecision: 6,
});

const BASE = { latitud: -34.6037, longitud: -58.3816 };

function relojControlable() {
  let tiempo = new Date('2026-11-22T12:00:00.000Z');
  return {
    ahora: () => new Date(tiempo.getTime()),
    avanzar: (ms) => { tiempo = new Date(tiempo.getTime() + ms); },
  };
}

function crearContexto({ servicioViajes } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioUbicacionesMemoria();
  const servicioConductores = {
    async consultarEstadoOperativo() {
      return { usuarioId: 'x', estadoOperativo: 'disponible', vehiculoActivoId: null };
    },
    async evaluarCandidato() {
      return { elegible: true, vehiculoId: randomUUID(), tipo: 'auto', plazas: 4, accesible: false };
    },
  };
  const servicioMapas = {
    async geocodificar() { return null; },
    async estimarRuta() { return { distanciaMetros: 100, duracionSegundos: 30 }; },
  };

  const casos = crearCasosUbicacion({
    repositorio, servicioConductores, servicioMapas, servicioViajes, reloj,
    configuracion: CONFIGURACION,
  });
  return { casos, repositorio, reloj };
}

function datos(extra = {}) {
  return { latitud: BASE.latitud, longitud: BASE.longitud, exactitudMetros: 5, ...extra };
}

test('cada posición guardada se avisa por el puerto, con el dato ya normalizado', async () => {
  const avisos = [];
  const { casos } = crearContexto({
    servicioViajes: {
      async publicarPosicionDeConductor(aviso) {
        avisos.push(aviso);
        return { publicado: true };
      },
    },
  });

  const chofer = { id: randomUUID(), rol: 'chofer' };
  const { posicion } = await casos.registrarPosicion({ actor: chofer, datos: datos({ rumbo: 90 }) });

  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].conductorUsuarioId, chofer.id);
  // Se avisa la posición pública ya guardada, no el cuerpo del pedido: así el suscriptor del
  // SSE recibe exactamente lo mismo que devuelve la API, con geohash y marcas incluidas.
  assert.deepEqual(avisos[0].posicion, posicion);
  assert.equal(avisos[0].posicion.latitud, BASE.latitud);
});

test('una posición rechazada por antigua no genera aviso', async () => {
  const avisos = [];
  const { casos, reloj } = crearContexto({
    servicioViajes: {
      async publicarPosicionDeConductor(aviso) { avisos.push(aviso); return { publicado: true }; },
    },
  });

  const chofer = { id: randomUUID(), rol: 'chofer' };
  reloj.avanzar(60_000);
  await casos.registrarPosicion({ actor: chofer, datos: datos() });
  assert.equal(avisos.length, 1);

  // Una marca anterior a la vigente se rechaza con POSICION_ANTIGUA; no hay nada nuevo que
  // contar, así que tampoco hay aviso.
  await assert.rejects(
    casos.registrarPosicion({
      actor: chofer,
      datos: datos({ registradaEn: new Date('2026-11-22T12:00:00.000Z').toISOString() }),
    }),
    (error) => error.codigo === 'POSICION_ANTIGUA',
  );
  assert.equal(avisos.length, 1, 'el aviso no debe repetirse por una posición descartada');
});

test('si el seguimiento falla, el reporte de posición sigue en pie', async () => {
  const { casos, repositorio } = crearContexto({
    servicioViajes: {
      async publicarPosicionDeConductor() {
        throw new Error('M6 se cayó');
      },
    },
  });

  const chofer = { id: randomUUID(), rol: 'chofer' };
  // La posición alimenta la búsqueda de candidatos del despacho: perder el reporte por un
  // fallo del seguimiento sería cambiar un extra por el dato que sostiene la operación.
  const { posicion } = await casos.registrarPosicion({ actor: chofer, datos: datos() });
  assert.equal(posicion.conductorUsuarioId, chofer.id);

  const vigente = await repositorio.obtenerVigente(chofer.id);
  assert.ok(vigente, 'la posición tiene que haber quedado guardada');
});

test('sin puerto cableado el reporte funciona igual', async () => {
  const { casos } = crearContexto();
  const chofer = { id: randomUUID(), rol: 'chofer' };
  const { posicion } = await casos.registrarPosicion({ actor: chofer, datos: datos() });
  assert.equal(posicion.conductorUsuarioId, chofer.id);
});

test('el puerto interno para M6 lee sin actor y devuelve null si no hay posición', async () => {
  const { casos } = crearContexto();
  const chofer = { id: randomUUID(), rol: 'chofer' };

  assert.equal(
    await casos.obtenerPosicionDeConductor({ conductorUsuarioId: chofer.id }), null,
    'un conductor sin posición vigente no es un error: es null',
  );

  await casos.registrarPosicion({ actor: chofer, datos: datos() });
  const leida = await casos.obtenerPosicionDeConductor({ conductorUsuarioId: chofer.id });
  assert.equal(leida.conductorUsuarioId, chofer.id);
  assert.equal(leida.latitud, BASE.latitud);
});

test('obtenerPosicionVigente sigue exigiendo actor autorizado', async () => {
  const { casos } = crearContexto();
  const chofer = { id: randomUUID(), rol: 'chofer' };
  await casos.registrarPosicion({ actor: chofer, datos: datos() });

  // El puerto interno no debilita la ruta pública: un pasajero sigue sin poder pedir la
  // posición de un conductor cualquiera. La recibe sólo por el SSE de su propio viaje.
  await assert.rejects(
    casos.obtenerPosicionVigente({
      actor: { id: randomUUID(), rol: 'pasajero' }, usuarioId: chofer.id,
    }),
    (error) => error.codigo === 'UBICACION_AJENA',
  );
});
