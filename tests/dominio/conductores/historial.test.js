import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosConductores } from '../../../src/dominio/conductores/servicio.js';
import { Conductor } from '../../../src/dominio/conductores/modelos.js';
import { crearRepositorioConductoresMemoria } from '../../../src/infra/memoria/conductores/repositorioConductoresMemoria.js';

const AHORA = new Date('2026-11-20T12:00:00.000Z');
const CHOFER = Object.freeze({ id: 'chofer-de-prueba', rol: 'chofer' });
const ORIGEN = Object.freeze({ latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' });
const DESTINO = Object.freeze({ latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' });

function viajeVista(conductorId, { id = randomUUID(), creadoEn, estado = 'finalizado' } = {}) {
  return {
    id,
    usuarioId: `pasajero-${id}`,
    conductorId,
    estado,
    origen: ORIGEN,
    destino: DESTINO,
    estimacion: { distanciaMetros: 3200, duracionSegundos: 720 },
    recorrido: { distanciaMetros: 3300, duracionSegundos: 760 },
    capacidadPasajeros: 4,
    creadoEn,
    finalizadoEn: creadoEn,
  };
}

function crearContexto({ viajes = [] } = {}) {
  const repositorio = crearRepositorioConductoresMemoria();
  const llamadas = [];
  const servicioViajes = {
    async listarHistorialConductor(datos) {
      llamadas.push(datos);
      const propios = viajes
        .filter((viaje) => viaje.conductorId === datos.conductorUsuarioId)
        .sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime()
          || (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0)));
      return {
        viajes: propios.slice(datos.desplazamiento, datos.desplazamiento + datos.limite),
        total: propios.length,
      };
    },
  };
  const casos = crearCasosConductores({
    repositorio,
    servicioIdentidad: {},
    servicioViajes,
    reloj: { ahora: () => AHORA },
  });
  return { casos, repositorio, llamadas };
}

async function sembrarPerfil(repositorio, usuarioId) {
  const perfil = new Conductor({
    id: randomUUID(),
    usuarioId,
    telefono: '+54 11 5555-1234',
    biografia: null,
    estadoHabilitacion: 'habilitado',
    motivoHabilitacion: null,
    estadoOperativo: 'disponible',
    vehiculoActivoId: null,
    creadoEn: AHORA,
    actualizadoEn: AHORA,
  });
  await repositorio.guardarPerfil(perfil);
  return perfil;
}

test('el historial exige rol chofer fuera de HTTP, incluso desde el dominio', async () => {
  const { casos, llamadas } = crearContexto();

  for (const rol of ['pasajero', 'operador', 'administrador']) {
    await assert.rejects(
      casos.listarHistorialViajes({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'USUARIO_NO_ES_CONDUCTOR' && error.estadoHttp === 403,
      `rol ${rol}`,
    );
  }
  assert.equal(llamadas.length, 0, 'no debe consultar M6 si el rol no corresponde');
});

test('exige que el conductor tenga perfil creado, como el resto de /conductores/me', async () => {
  const { casos, llamadas } = crearContexto();

  await assert.rejects(
    casos.listarHistorialViajes({ actor: CHOFER }),
    (error) => error.codigo === 'CONDUCTOR_NO_ENCONTRADO' && error.estadoHttp === 404,
  );
  assert.equal(llamadas.length, 0);
});

test('usa el id del actor y no otro identificador para filtrar en M6', async () => {
  const otroChofer = 'otro-chofer';
  const propios = [
    viajeVista(CHOFER.id, { creadoEn: new Date('2026-01-02T10:00:00.000Z') }),
    viajeVista(CHOFER.id, { creadoEn: new Date('2026-01-01T10:00:00.000Z') }),
  ];
  const ajenos = [viajeVista(otroChofer, { creadoEn: new Date('2026-01-03T10:00:00.000Z') })];
  const { casos, repositorio, llamadas } = crearContexto({ viajes: [...propios, ...ajenos] });
  await sembrarPerfil(repositorio, CHOFER.id);
  await sembrarPerfil(repositorio, otroChofer);

  const resultado = await casos.listarHistorialViajes({ actor: CHOFER });

  assert.deepEqual(llamadas, [{
    conductorUsuarioId: CHOFER.id,
    limite: 20,
    desplazamiento: 0,
  }]);
  assert.deepEqual(resultado.viajes.map((viaje) => viaje.id), propios.map((viaje) => viaje.id));
  assert.equal(resultado.viajes.some((viaje) => viaje.conductorId === otroChofer), false);
});

test('el límite por defecto es 20 y el máximo 100', async () => {
  const { casos, repositorio, llamadas } = crearContexto();
  await sembrarPerfil(repositorio, CHOFER.id);

  await casos.listarHistorialViajes({ actor: CHOFER });
  await casos.listarHistorialViajes({ actor: CHOFER, limite: 100 });

  assert.deepEqual(
    llamadas.map((llamada) => llamada.limite),
    [20, 100],
  );
});

test('traduce el cursor a desplazamiento antes de llamar al puerto de M6', async () => {
  const { casos, repositorio, llamadas } = crearContexto();
  await sembrarPerfil(repositorio, CHOFER.id);

  await casos.listarHistorialViajes({ actor: CHOFER, limite: 2, cursor: '3' });

  assert.deepEqual(llamadas, [{
    conductorUsuarioId: CHOFER.id,
    limite: 2,
    desplazamiento: 3,
  }]);
});

test('calcula siguienteCursor con el total de M6 y lo omite en la última página', async () => {
  const viajes = Array.from({ length: 5 }, (_, indice) => viajeVista(CHOFER.id, {
    creadoEn: new Date(`2026-01-0${indice + 1}T10:00:00.000Z`),
  }));
  const { casos, repositorio } = crearContexto({ viajes });
  await sembrarPerfil(repositorio, CHOFER.id);
  const esperados = [...viajes].reverse().map((viaje) => viaje.id);

  const primera = await casos.listarHistorialViajes({ actor: CHOFER, limite: 2 });
  assert.deepEqual(primera.viajes.map((viaje) => viaje.id), esperados.slice(0, 2));
  assert.equal(primera.siguienteCursor, '2');

  const segunda = await casos.listarHistorialViajes({
    actor: CHOFER, limite: 2, cursor: primera.siguienteCursor,
  });
  assert.deepEqual(segunda.viajes.map((viaje) => viaje.id), esperados.slice(2, 4));
  assert.equal(segunda.siguienteCursor, '4');

  const tercera = await casos.listarHistorialViajes({
    actor: CHOFER, limite: 2, cursor: segunda.siguienteCursor,
  });
  assert.deepEqual(tercera.viajes.map((viaje) => viaje.id), esperados.slice(4));
  assert.equal(tercera.siguienteCursor, null);

  const fueraDeRango = await casos.listarHistorialViajes({ actor: CHOFER, cursor: '10' });
  assert.deepEqual(fueraDeRango.viajes, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
});

test('la respuesta del historial no incluye total', async () => {
  const viajes = [viajeVista(CHOFER.id, { creadoEn: new Date('2026-01-01T10:00:00.000Z') })];
  const { casos, repositorio } = crearContexto({ viajes });
  await sembrarPerfil(repositorio, CHOFER.id);

  const resultado = await casos.listarHistorialViajes({ actor: CHOFER });

  assert.deepEqual(Object.keys(resultado).sort(), ['siguienteCursor', 'viajes']);
  assert.equal(resultado.total, undefined);
  assert.deepEqual(resultado.viajes, viajes, 'el dominio reenvía la proyección de M6 tal cual');
});

test('rechaza límites y cursores inválidos con los códigos del contrato', async () => {
  const { casos, repositorio } = crearContexto();
  await sembrarPerfil(repositorio, CHOFER.id);

  for (const cursor of ['no-es-un-numero', '-1', '1.5', '', '99999999999999999999']) {
    await assert.rejects(
      casos.listarHistorialViajes({ actor: CHOFER, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
      `cursor ${cursor}`,
    );
  }

  for (const limite of [0, -1, 101, 2.5]) {
    await assert.rejects(
      casos.listarHistorialViajes({ actor: CHOFER, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
      `límite ${limite}`,
    );
  }
});
