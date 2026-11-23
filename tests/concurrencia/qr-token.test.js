import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosViajes } from '../../src/dominio/viajes/servicio.js';
import { hashearTokenQr } from '../../src/dominio/viajes/valores.js';
import { crearRepositorioViajesMemoria } from '../../src/infra/memoria/viajes/repositorioViajesMemoria.js';
import { crearBusEventosMemoria } from '../../src/infra/viajes/busEventosMemoria.js';

/**
 * RF-8.3, ADR 13 (decisión 2). Un token QR es de un solo uso: N consumos simultáneos deben
 * dejar pasar exactamente uno. En memoria el consumo es una sección crítica síncrona, así
 * que el conteo es determinista; la misma invariante en PostgreSQL depende del `UPDATE`
 * condicional y se verifica en `tests/integracion/viajes-pg.test.js`.
 */

const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const CANTIDAD_INTENTOS = 20;

function armar() {
  const repositorio = crearRepositorioViajesMemoria();
  const reloj = { ahora: () => new Date('2026-11-08T12:00:00.000Z') };
  const cliente = { id: randomUUID(), rol: 'pasajero' };
  const conductor = { id: randomUUID(), rol: 'chofer' };
  const solicitudId = randomUUID();

  const casos = crearCasosViajes({
    repositorio,
    servicioDespacho: {
      async obtenerAsignacion({ solicitudId: pedido }) {
        if (pedido !== solicitudId) return null;
        return {
          solicitudId,
          clienteUsuarioId: cliente.id,
          conductorUsuarioId: conductor.id,
          vehiculoId: randomUUID(),
          origen: ORIGEN,
          destino: DESTINO,
          estimacion: { distanciaMetros: 2_000, duracionSegundos: 400 },
        };
      },
      async reabrirSolicitud() { return null; },
      async completarSolicitud() { return null; },
      async cancelarSolicitudDesdeViaje() { return null; },
    },
    servicioConductores: {
      async liberar() { return true; },
      async obtenerCapacidadVehiculo() { return 4; },
    },
    servicioTarifas: {},
    servicioMapas: null,
    busEventos: crearBusEventosMemoria(),
    reloj,
    configuracion: {
      graciaCancelacionMs: 120_000,
      intentosCodigoMaximos: 5,
      compartidoDesvioMaximoM: 2_000,
      compartidoDemoraMaximaS: 600,
    },
  });

  return { casos, repositorio, cliente, conductor, solicitudId };
}

async function viajeConToken() {
  const contexto = armar();
  const { viaje } = await contexto.casos.crearViaje({
    actor: contexto.conductor,
    datos: { solicitudId: contexto.solicitudId },
  });
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  const emision = await contexto.casos.emitirTokenQr({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  return { ...contexto, viajeId: viaje.id, token: emision.token };
}

test('RF-8.3: N consumos simultáneos de un token QR dejan exactamente uno', async () => {
  const { repositorio, viajeId, token } = await viajeConToken();
  const ahora = new Date('2026-11-08T12:00:00.000Z');

  const resultados = await Promise.all(Array.from({ length: CANTIDAD_INTENTOS }, () =>
    repositorio.consumirTokenQr({ viajeId, tokenHash: hashearTokenQr(token), ahora })));

  assert.equal(
    resultados.filter((consumido) => consumido).length,
    1,
    'el token es de un solo uso: un único consumo exitoso',
  );
  assert.equal(resultados.filter((consumido) => !consumido).length, CANTIDAD_INTENTOS - 1);
});

test('RF-8.3: N inicios simultáneos con el mismo token arrancan un solo viaje', async () => {
  const contexto = await viajeConToken();

  const resultados = await Promise.allSettled(Array.from({ length: CANTIDAD_INTENTOS }, () =>
    contexto.casos.iniciarViaje({
      actor: contexto.conductor,
      viajeId: contexto.viajeId,
      datos: { qrToken: contexto.token },
    })));

  assert.equal(
    resultados.filter((resultado) => resultado.status === 'fulfilled').length,
    1,
    'exactamente un inicio avanza el viaje',
  );

  const { viaje } = await contexto.casos.obtenerViaje({
    actor: contexto.conductor, viajeId: contexto.viajeId,
  });
  assert.equal(viaje.estado, 'en_curso');
});
