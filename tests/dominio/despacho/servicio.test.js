import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosDespacho } from '../../../src/dominio/despacho/servicio.js';
import { crearRepositorioDespachoMemoria } from '../../../src/infra/memoria/despacho/repositorioDespachoMemoria.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };

function relojControlable(inicio = new Date('2026-11-07T18:00:00.000Z')) {
  let actual = inicio;
  return {
    ahora: () => actual,
    avanzar: (ms) => {
      actual = new Date(actual.getTime() + ms);
      return actual;
    },
  };
}

function servicioConductoresFalso(disponibles = []) {
  const estados = new Map(disponibles.map((usuarioId) => [usuarioId, 'disponible']));
  return {
    estados,
    async reservar({ usuarioId }) {
      if (estados.get(usuarioId) !== 'disponible') return false;
      estados.set(usuarioId, 'reservado');
      return true;
    },
    async ocupar({ usuarioId }) {
      if (estados.get(usuarioId) !== 'reservado') return false;
      estados.set(usuarioId, 'ocupado');
      return true;
    },
    async liberar({ usuarioId }) {
      if (!['reservado', 'ocupado'].includes(estados.get(usuarioId))) return false;
      estados.set(usuarioId, 'disponible');
      return true;
    },
    async liberarReserva({ usuarioId }) {
      if (estados.get(usuarioId) !== 'reservado') return false;
      estados.set(usuarioId, 'disponible');
      return true;
    },
  };
}

function servicioUbicacionFalso(candidatos) {
  return {
    async buscarCercanos() {
      return { origen: ORIGEN, radio: 3_000, candidatos };
    },
  };
}

const servicioMapasFalso = {
  async estimarRuta() {
    return { distanciaMetros: 2_100, duracionSegundos: 420 };
  },
};

function candidato(conductorUsuarioId, distanciaMetros = 500) {
  return {
    conductorUsuarioId,
    vehiculoId: randomUUID(),
    tipo: 'auto',
    plazas: 4,
    accesible: false,
    distanciaMetros,
    etaSegundos: 120,
  };
}

function armar({ candidatos = [], configuracion = {} } = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioDespachoMemoria();
  const servicioConductores = servicioConductoresFalso(
    candidatos.map((c) => c.conductorUsuarioId),
  );
  const casos = crearCasosDespacho({
    repositorio,
    servicioConductores,
    servicioUbicacion: servicioUbicacionFalso(candidatos),
    servicioMapas: servicioMapasFalso,
    reloj,
    configuracion: {
      ofertaTtlMs: 30_000,
      busquedaMs: 180_000,
      ofertasSimultaneas: 3,
      radioBusquedaM: 3_000,
      ...configuracion,
    },
  });
  return { casos, repositorio, reloj, servicioConductores };
}

const cliente = { id: randomUUID(), rol: 'pasajero' };
const operador = { id: randomUUID(), rol: 'operador' };
const datosSolicitud = { origen: ORIGEN, destino: DESTINO, plazas: 2 };

test('RF-5.1: la solicitud nace buscando, estima el recorrido y emite ofertas', async () => {
  const chofer = randomUUID();
  const { casos, repositorio } = armar({ candidatos: [candidato(chofer)] });

  const { solicitud, ofertasEmitidas } = await casos.crearSolicitud({
    actor: cliente, datos: datosSolicitud,
  });

  assert.equal(solicitud.estado, 'buscando');
  assert.equal(solicitud.plazas, 2);
  assert.equal(solicitud.estimacion.distanciaMetros, 2_100);
  assert.equal(solicitud.conductorUsuarioId, null);
  assert.equal(ofertasEmitidas, 1);

  const eventos = await repositorio.listarEventos(solicitud.id);
  const tipos = eventos.map((evento) => evento.tipo);
  assert.deepEqual(tipos, ['solicitud_creada', 'busqueda_iniciada', 'oferta_emitida']);
});

test('RF-5.1: el destino no puede coincidir con el origen', async () => {
  const { casos } = armar();
  await assert.rejects(
    () => casos.crearSolicitud({ actor: cliente, datos: { origen: ORIGEN, destino: ORIGEN } }),
    (error) => error.codigo === 'DATO_DESPACHO_INVALIDO' && error.estadoHttp === 400,
  );
});

test('RF-5.1: una moto no admite más de una plaza', async () => {
  const { casos } = armar();
  await assert.rejects(
    () => casos.crearSolicitud({
      actor: cliente,
      datos: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'moto', plazas: 2 },
    }),
    (error) => error.codigo === 'DATO_DESPACHO_INVALIDO',
  );
});

test('RF-5.1: un cliente no puede tener dos solicitudes activas', async () => {
  const { casos } = armar({ candidatos: [candidato(randomUUID())] });
  await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  await assert.rejects(
    () => casos.crearSolicitud({ actor: cliente, datos: datosSolicitud }),
    (error) => error.codigo === 'SOLICITUD_ACTIVA' && error.estadoHttp === 409,
  );
});

test('RF-5.1: sólo un pasajero puede solicitar un viaje', async () => {
  const { casos } = armar();
  await assert.rejects(
    () => casos.crearSolicitud({ actor: { id: randomUUID(), rol: 'chofer' }, datos: datosSolicitud }),
    (error) => error.codigo === 'USUARIO_NO_ES_CLIENTE' && error.estadoHttp === 403,
  );
});

test('RF-5.2: la activación desde reserva es idempotente por identificador de reserva', async () => {
  const { casos } = armar({ candidatos: [candidato(randomUUID())] });
  const reservaId = randomUUID();
  const datos = { ...datosSolicitud, reservaId, clienteUsuarioId: cliente.id };

  const primera = await casos.crearSolicitudDesdeReserva({ actor: operador, datos });
  const segunda = await casos.crearSolicitudDesdeReserva({ actor: operador, datos });

  assert.equal(primera.reutilizada, false);
  assert.equal(segunda.reutilizada, true);
  assert.equal(primera.solicitud.id, segunda.solicitud.id);
  assert.equal(primera.solicitud.reservaId, reservaId);
});

test('RF-5.3: no se vuelve a ofertar al mismo conductor en rondas sucesivas', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  const segunda = await casos.reintentarBusqueda({ actor: operador, solicitudId: solicitud.id });
  assert.equal(segunda.ofertasEmitidas, 0);
});

test('RF-5.3: se emiten como máximo las ofertas simultáneas configuradas', async () => {
  const candidatos = [candidato(randomUUID(), 100), candidato(randomUUID(), 200),
    candidato(randomUUID(), 300), candidato(randomUUID(), 400)];
  const { casos } = armar({ candidatos, configuracion: { ofertasSimultaneas: 2 } });

  const { ofertasEmitidas } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  assert.equal(ofertasEmitidas, 2);
});

test('RF-5.5: el conductor ve su oferta vigente y la acepta', async () => {
  const chofer = randomUUID();
  const { casos, servicioConductores } = armar({ candidatos: [candidato(chofer)] });
  await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  assert.equal(ofertas.length, 1);

  const respuesta = await casos.responderOferta({
    actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' },
  });

  assert.equal(respuesta.solicitud.estado, 'asignada');
  assert.equal(respuesta.solicitud.conductorUsuarioId, chofer);
  assert.equal(servicioConductores.estados.get(chofer), 'ocupado');
});

test('RF-5.5: un conductor no puede responder la oferta de otro', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const { ofertas } = await casos.listarOfertasDeConductor({ actor: { id: chofer, rol: 'chofer' } });

  await assert.rejects(
    () => casos.responderOferta({
      actor: { id: randomUUID(), rol: 'chofer' },
      ofertaId: ofertas[0].id,
      datos: { decision: 'aceptada' },
    }),
    (error) => error.codigo === 'OFERTA_AJENA' && error.estadoHttp === 403,
  );
});

test('RF-5.5: el rechazo libera la oferta y dispara una nueva ronda', async () => {
  const primero = randomUUID();
  const segundo = randomUUID();
  const candidatos = [candidato(primero, 100), candidato(segundo, 200)];
  const { casos, repositorio } = armar({ candidatos, configuracion: { ofertasSimultaneas: 1 } });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  const actor = { id: primero, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  const respuesta = await casos.responderOferta({
    actor, ofertaId: ofertas[0].id, datos: { decision: 'rechazada' },
  });

  assert.equal(respuesta.oferta.estado, 'rechazada');
  assert.equal(respuesta.solicitud, null);

  const ofertadosTrasRechazo = await repositorio.listarConductoresOfertados(solicitud.id);
  assert.deepEqual(ofertadosTrasRechazo.sort(), [primero, segundo].sort());
});

test('RF-5.4: una oferta vencida no puede aceptarse', async () => {
  const chofer = randomUUID();
  const { casos, reloj } = armar({
    candidatos: [candidato(chofer)], configuracion: { ofertaTtlMs: 10_000 },
  });
  await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });

  reloj.avanzar(10_001);

  await assert.rejects(
    () => casos.responderOferta({
      actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' },
    }),
    (error) => error.codigo === 'OFERTA_VENCIDA' && error.estadoHttp === 409,
  );
});

test('RF-5.4: las ofertas vencen sin intervención del conductor', async () => {
  const chofer = randomUUID();
  const { casos, reloj } = armar({
    candidatos: [candidato(chofer)], configuracion: { ofertaTtlMs: 10_000 },
  });
  await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  reloj.avanzar(10_001);
  const resumen = await casos.procesarVencimientos();

  assert.equal(resumen.ofertasVencidas, 1);
  const vigentes = await casos.listarOfertasDeConductor({ actor: { id: chofer, rol: 'chofer' } });
  assert.equal(vigentes.ofertas.length, 0);
});

test('RF-5.8: la búsqueda se cierra como sin_conductores al agotar la ventana', async () => {
  const { casos, reloj } = armar({ configuracion: { busquedaMs: 20_000 } });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  reloj.avanzar(20_001);
  const resumen = await casos.procesarVencimientos();
  assert.equal(resumen.busquedasCerradas, 1);

  const { solicitud: cerrada } = await casos.obtenerSolicitud({
    actor: cliente, solicitudId: solicitud.id,
  });
  assert.equal(cerrada.estado, 'sin_conductores');
  assert.ok(cerrada.motivoCierre);

  const { eventos } = await casos.listarEventos({ actor: cliente, solicitudId: solicitud.id });
  assert.ok(eventos.some((evento) => evento.tipo === 'busqueda_agotada'));
});

test('RF-5.7: el cliente cancela antes de la asignación', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  const { solicitud: cancelada } = await casos.cancelarSolicitud({
    actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Ya no necesito el viaje' },
  });

  assert.equal(cancelada.estado, 'cancelada');
  assert.equal(cancelada.motivoCierre, 'Ya no necesito el viaje');

  const { ofertas } = await casos.listarOfertasDeConductor({ actor: { id: chofer, rol: 'chofer' } });
  assert.equal(ofertas.length, 0);
});

test('RF-5.7: la cancelación posterior a la asignación libera al conductor', async () => {
  const chofer = randomUUID();
  const { casos, servicioConductores } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });

  await casos.cancelarSolicitud({
    actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Surgió un imprevisto' },
  });

  // Cerrar el viaje devuelve al conductor a `disponible`, no lo saca de servicio: él no
  // decidió dejar de trabajar porque el pasajero canceló.
  assert.equal(servicioConductores.estados.get(chofer), 'disponible');
});

test('RF-5.7: una solicitud ya cerrada no admite otra cancelación', async () => {
  const { casos } = armar();
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  await casos.cancelarSolicitud({
    actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Cambio de planes' },
  });

  await assert.rejects(
    () => casos.cancelarSolicitud({
      actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Cambio de planes' },
    }),
    (error) => error.codigo === 'SOLICITUD_NO_CANCELABLE' && error.estadoHttp === 409,
  );
});

test('RF-5.7: un tercero no puede cancelar una solicitud ajena', async () => {
  const { casos } = armar();
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  await assert.rejects(
    () => casos.cancelarSolicitud({
      actor: { id: randomUUID(), rol: 'pasajero' },
      solicitudId: solicitud.id,
      datos: { motivo: 'Intento de cancelación ajena' },
    }),
    (error) => error.codigo === 'SOLICITUD_AJENA' && error.estadoHttp === 403,
  );
});

test('RF-5.9: la bitácora registra la secuencia completa del despacho', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });
  await casos.cancelarSolicitud({
    actor: operador, solicitudId: solicitud.id, datos: { motivo: 'Cancelado por operación' },
  });

  const { eventos } = await casos.listarEventos({ actor: operador, solicitudId: solicitud.id });
  const tipos = eventos.map((evento) => evento.tipo);
  assert.deepEqual(tipos, [
    'solicitud_creada', 'busqueda_iniciada', 'oferta_emitida',
    'oferta_aceptada', 'solicitud_asignada', 'solicitud_cancelada',
  ]);
});

test('puerto M6: completarSolicitud cierra la asignada y registra el evento', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });

  const completada = await casos.completarSolicitud({ solicitudId: solicitud.id });

  assert.equal(completada.estado, 'completada');
  assert.ok(completada.cerradaEn);
  assert.equal(completada.motivoCierre, 'Viaje finalizado.');

  const { solicitud: vista } = await casos.obtenerSolicitud({
    actor: cliente, solicitudId: solicitud.id,
  });
  assert.equal(vista.estado, 'completada');

  const { eventos } = await casos.listarEventos({ actor: cliente, solicitudId: solicitud.id });
  assert.equal(eventos.at(-1).tipo, 'solicitud_completada');
  assert.equal(eventos.filter((evento) => evento.tipo === 'solicitud_completada').length, 1);

  // Terminal: un segundo cierre no cambia nada ni registra otro evento.
  assert.equal(await casos.completarSolicitud({ solicitudId: solicitud.id }), null);
  const { eventos: posteriores } = await casos.listarEventos({
    actor: cliente, solicitudId: solicitud.id,
  });
  assert.equal(posteriores.length, eventos.length);
});

test('puerto M6: completarSolicitud no cierra una solicitud que sólo busca', async () => {
  const { casos } = armar();
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  assert.equal(await casos.completarSolicitud({ solicitudId: solicitud.id }), null);

  const { solicitud: vista } = await casos.obtenerSolicitud({
    actor: cliente, solicitudId: solicitud.id,
  });
  assert.equal(vista.estado, 'buscando');
});

test('puerto M6: cancelarSolicitudDesdeViaje cierra la asignada sin liberar al conductor',
  async () => {
    const chofer = randomUUID();
    const { casos, servicioConductores } = armar({ candidatos: [candidato(chofer)] });
    const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
    const actor = { id: chofer, rol: 'chofer' };
    const { ofertas } = await casos.listarOfertasDeConductor({ actor });
    await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });

    const cancelada = await casos.cancelarSolicitudDesdeViaje({
      solicitudId: solicitud.id,
      motivo: 'Cancelado desde el viaje',
      actorUsuarioId: cliente.id,
      origen: 'cliente',
    });

    assert.equal(cancelada.estado, 'cancelada');
    assert.equal(cancelada.motivoCierre, 'Cancelado desde el viaje');
    assert.equal(
      servicioConductores.estados.get(chofer), 'ocupado',
      'M6 libera al conductor; este puerto no vuelve a hacerlo',
    );

    const { eventos } = await casos.listarEventos({ actor: cliente, solicitudId: solicitud.id });
    const evento = eventos.at(-1);
    assert.equal(evento.tipo, 'solicitud_cancelada');
    assert.equal(evento.actorUsuarioId, cliente.id);
    assert.deepEqual(evento.datos, { motivo: 'Cancelado desde el viaje', origen: 'cliente' });

    assert.equal(await casos.cancelarSolicitudDesdeViaje({
      solicitudId: solicitud.id,
      motivo: 'Segundo intento',
      actorUsuarioId: cliente.id,
      origen: 'cliente',
    }), null);
  });

test('puerto M6: cancelarSolicitudDesdeViaje no toca una solicitud ya completada', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });
  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });
  await casos.completarSolicitud({ solicitudId: solicitud.id });

  assert.equal(await casos.cancelarSolicitudDesdeViaje({
    solicitudId: solicitud.id,
    motivo: 'Intento tardío',
    actorUsuarioId: cliente.id,
    origen: 'operador',
  }), null);
});

test('puerto M6: obtenerAsignacion sólo devuelve datos de solicitudes asignadas', async () => {
  const chofer = randomUUID();
  const { casos } = armar({ candidatos: [candidato(chofer)] });
  const { solicitud } = await casos.crearSolicitud({ actor: cliente, datos: datosSolicitud });

  assert.equal(await casos.obtenerAsignacion({ solicitudId: solicitud.id }), null);

  const actor = { id: chofer, rol: 'chofer' };
  const { ofertas } = await casos.listarOfertasDeConductor({ actor });
  await casos.responderOferta({ actor, ofertaId: ofertas[0].id, datos: { decision: 'aceptada' } });

  const asignacion = await casos.obtenerAsignacion({ solicitudId: solicitud.id });
  assert.equal(asignacion.conductorUsuarioId, chofer);
  assert.equal(asignacion.clienteUsuarioId, cliente.id);
});
