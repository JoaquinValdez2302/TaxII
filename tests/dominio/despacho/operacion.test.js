import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosDespacho } from '../../../src/dominio/despacho/servicio.js';
import { SolicitudDespacho } from '../../../src/dominio/despacho/modelos.js';
import { crearRepositorioDespachoMemoria } from '../../../src/infra/memoria/despacho/repositorioDespachoMemoria.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const OPERADOR = Object.freeze({ id: 'operador-de-prueba', rol: 'operador' });
const DATOS = Object.freeze({ origen: ORIGEN, destino: DESTINO, plazas: 2 });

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
      estados.set(usuarioId, 'no_disponible');
      return true;
    },
    async liberarReserva({ usuarioId }) {
      if (estados.get(usuarioId) !== 'reservado') return false;
      estados.set(usuarioId, 'disponible');
      return true;
    },
  };
}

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
  const casos = crearCasosDespacho({
    repositorio,
    servicioConductores: servicioConductoresFalso(
      candidatos.map((c) => c.conductorUsuarioId),
    ),
    servicioUbicacion: {
      async buscarCercanos() {
        return { origen: ORIGEN, radio: 3_000, candidatos };
      },
    },
    servicioMapas: {
      async estimarRuta() {
        return { distanciaMetros: 2_100, duracionSegundos: 420 };
      },
    },
    reloj,
    configuracion: {
      ofertaTtlMs: 30_000,
      busquedaMs: 180_000,
      ofertasSimultaneas: 3,
      radioBusquedaM: 3_000,
      ...configuracion,
    },
  });
  return { casos, repositorio, reloj };
}

function clienteDePrueba(etiqueta) {
  return { id: `cliente-${etiqueta}`, rol: 'pasajero' };
}

/** Siembra una fila directa para fijar id y fecha, igual que hace el adaptador PostgreSQL. */
let secuencia = 0;
async function sembrarSolicitud(repositorio, { id, estado, creadoEn, clienteUsuarioId }) {
  secuencia += 1;
  const instante = new Date(creadoEn);
  const solicitud = new SolicitudDespacho({
    id: id ?? randomUUID(),
    clienteUsuarioId: clienteUsuarioId ?? `cliente-sembrado-${secuencia}`,
    reservaId: null,
    origen: ORIGEN,
    destino: DESTINO,
    tipoVehiculo: null,
    plazas: 2,
    accesible: false,
    estado,
    conductorUsuarioId: estado === 'asignada' || estado === 'completada'
      ? `conductor-${secuencia}`
      : null,
    vehiculoId: estado === 'asignada' || estado === 'completada'
      ? `vehiculo-${secuencia}`
      : null,
    estimacion: { distanciaMetros: 2_100, duracionSegundos: 420 },
    buscaHasta: new Date(instante.getTime() + 180_000),
    asignadaEn: null,
    cerradaEn: null,
    motivoCierre: null,
    creadoEn: instante,
    actualizadoEn: instante,
  });
  await repositorio.crearSolicitud(solicitud);
  return solicitud;
}

async function ofertaDe(casos, conductorUsuarioId, solicitudId) {
  const { ofertas } = await casos.listarOfertasDeConductor({
    actor: { id: conductorUsuarioId, rol: 'chofer' },
  });
  const oferta = ofertas.find((candidata) => candidata.solicitudId === solicitudId);
  assert.ok(oferta, `el conductor debe tener una oferta para ${solicitudId}`);
  return oferta;
}

test('el panel de solicitudes exige rol operador o administrador fuera de HTTP', async () => {
  const { casos } = armar();

  for (const rol of ['pasajero', 'chofer']) {
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }

  const administrador = await casos.listarSolicitudesOperacion({
    actor: { id: 'admin-de-prueba', rol: 'administrador' },
  });
  assert.deepEqual(administrador, { solicitudes: [], siguienteCursor: null, total: 0 });
});

test('por defecto lista sólo las búsquedas y usa la vista pública más los dos conteos',
  async () => {
    const { casos, repositorio } = armar();
    const { solicitud: enBusqueda } = await casos.crearSolicitud({
      actor: clienteDePrueba('uno'), datos: DATOS,
    });
    const { solicitud: cancelada } = await casos.crearSolicitud({
      actor: clienteDePrueba('dos'), datos: DATOS,
    });
    await casos.cancelarSolicitud({
      actor: clienteDePrueba('dos'), solicitudId: cancelada.id, datos: { motivo: 'Sin viaje' },
    });
    const sembrada = await repositorio.buscarSolicitud(enBusqueda.id);

    const resultado = await casos.listarSolicitudesOperacion({ actor: OPERADOR });

    assert.equal(resultado.total, 1);
    assert.equal(resultado.siguienteCursor, null);
    assert.equal(resultado.solicitudes.length, 1);

    const [item] = resultado.solicitudes;
    assert.equal(item.id, enBusqueda.id);
    assert.equal(item.estado, 'buscando');
    assert.deepEqual(
      Object.keys(item).sort(),
      [...Object.keys(sembrada.aPublico()), 'ofertasEmitidas', 'ofertasVigentes'].sort(),
    );
    assert.equal(item.ofertasEmitidas, 0);
    assert.equal(item.ofertasVigentes, 0);
    assert.equal('ofertas' in item, false);
  });

test('cada filtro de estado devuelve lo que corresponde y activas agrupa dos estados',
  async () => {
    const choferUno = randomUUID();
    const choferDos = randomUUID();
    const { casos } = armar({ candidatos: [candidato(choferUno), candidato(choferDos)] });

    const { solicitud: buscando } = await casos.crearSolicitud({
      actor: clienteDePrueba('buscando'), datos: DATOS,
    });

    const { solicitud: asignada } = await casos.crearSolicitud({
      actor: clienteDePrueba('asignada'), datos: DATOS,
    });
    const ofertaAsignada = await ofertaDe(casos, choferUno, asignada.id);
    await casos.responderOferta({
      actor: { id: choferUno, rol: 'chofer' },
      ofertaId: ofertaAsignada.id,
      datos: { decision: 'aceptada' },
    });

    const { solicitud: completada } = await casos.crearSolicitud({
      actor: clienteDePrueba('completada'), datos: DATOS,
    });
    const ofertaCompletada = await ofertaDe(casos, choferDos, completada.id);
    await casos.responderOferta({
      actor: { id: choferDos, rol: 'chofer' },
      ofertaId: ofertaCompletada.id,
      datos: { decision: 'aceptada' },
    });
    assert.ok(await casos.completarSolicitud({ solicitudId: completada.id }));

    const { solicitud: cancelada } = await casos.crearSolicitud({
      actor: clienteDePrueba('cancelada'), datos: DATOS,
    });
    await casos.cancelarSolicitud({
      actor: clienteDePrueba('cancelada'),
      solicitudId: cancelada.id,
      datos: { motivo: 'Conseguí otro transporte' },
    });

    const idsDe = async (estado) => {
      const { solicitudes, total } = await casos.listarSolicitudesOperacion({
        actor: OPERADOR, estado,
      });
      assert.equal(total, solicitudes.length, `total de ${estado}`);
      return solicitudes.map((solicitud) => solicitud.id).sort();
    };

    assert.deepEqual(await idsDe(undefined), [buscando.id]);
    assert.deepEqual(await idsDe('buscando'), [buscando.id]);
    assert.deepEqual(await idsDe('asignada'), [asignada.id]);
    assert.deepEqual(await idsDe('cancelada'), [cancelada.id]);
    assert.deepEqual(await idsDe('sin_conductores'), []);
    assert.deepEqual(await idsDe('activas'), [buscando.id, asignada.id].sort());
    assert.deepEqual(
      await idsDe('todas'),
      [buscando.id, asignada.id, completada.id, cancelada.id].sort(),
    );

    // `completada` sólo aparece dentro de `todas`; no es un valor de filtro del contrato.
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: OPERADOR, estado: 'completada' }),
      (error) => error.codigo === 'DATOS_INVALIDOS' && error.estadoHttp === 400,
    );
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: OPERADOR, estado: 'en_curso' }),
      (error) => error.codigo === 'DATOS_INVALIDOS',
    );
  });

test('la búsqueda agotada aparece como sin_conductores y sale de buscando', async () => {
  const { casos, reloj } = armar({ configuracion: { busquedaMs: 20_000 } });
  const { solicitud } = await casos.crearSolicitud({
    actor: clienteDePrueba('agotada'), datos: DATOS,
  });

  reloj.avanzar(20_001);
  const resumen = await casos.procesarVencimientos();
  assert.equal(resumen.busquedasCerradas, 1);

  const abiertas = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
  assert.deepEqual(abiertas.solicitudes, []);

  const cerradas = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, estado: 'sin_conductores',
  });
  assert.equal(cerradas.total, 1);
  assert.equal(cerradas.solicitudes[0].id, solicitud.id);
  assert.equal(cerradas.solicitudes[0].estado, 'sin_conductores');
  assert.ok(cerradas.solicitudes[0].motivoCierre);

  const todas = await casos.listarSolicitudesOperacion({ actor: OPERADOR, estado: 'todas' });
  assert.equal(todas.total, 1);
});

test('ordena por creadoEn ascendente con el id como desempate estable', async () => {
  const { casos, repositorio } = armar();
  const antiguo = await sembrarSolicitud(repositorio, {
    id: '00000000-0000-4000-8000-000000000001',
    estado: 'buscando',
    creadoEn: '2026-01-01T10:00:00.000Z',
  });
  const primero = await sembrarSolicitud(repositorio, {
    id: '00000000-0000-4000-8000-000000000002',
    estado: 'cancelada',
    creadoEn: '2026-02-01T10:00:00.000Z',
  });
  const segundo = await sembrarSolicitud(repositorio, {
    id: '00000000-0000-4000-8000-000000000003',
    estado: 'sin_conductores',
    creadoEn: '2026-02-01T10:00:00.000Z',
  });
  const reciente = await sembrarSolicitud(repositorio, {
    id: '00000000-0000-4000-8000-000000000004',
    estado: 'completada',
    creadoEn: '2026-03-01T10:00:00.000Z',
  });

  const { solicitudes } = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, estado: 'todas',
  });

  assert.deepEqual(
    solicitudes.map((solicitud) => solicitud.id),
    [antiguo.id, primero.id, segundo.id, reciente.id],
  );

  const soloBuscando = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
  assert.deepEqual(soloBuscando.solicitudes.map((solicitud) => solicitud.id), [antiguo.id]);
});

test('pagina por desplazamiento e informa el total fuera de la página', async () => {
  const { casos, repositorio } = armar();
  const sembradas = [];
  for (let indice = 0; indice < 5; indice += 1) {
    sembradas.push(await sembrarSolicitud(repositorio, {
      id: `00000000-0000-4000-8000-00000000010${indice}`,
      estado: 'buscando',
      creadoEn: `2026-01-0${indice + 1}T10:00:00.000Z`,
    }));
  }

  const primera = await casos.listarSolicitudesOperacion({ actor: OPERADOR, limite: 2 });
  assert.equal(primera.solicitudes.length, 2);
  assert.equal(primera.total, 5);
  assert.equal(primera.siguienteCursor, '2');
  assert.deepEqual(primera.solicitudes.map((s) => s.id), sembradas.slice(0, 2).map((s) => s.id));

  const segunda = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, limite: 2, cursor: primera.siguienteCursor,
  });
  assert.equal(segunda.total, 5);
  assert.equal(segunda.siguienteCursor, '4');
  assert.deepEqual(segunda.solicitudes.map((s) => s.id), sembradas.slice(2, 4).map((s) => s.id));

  const tercera = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, limite: 2, cursor: segunda.siguienteCursor,
  });
  assert.equal(tercera.total, 5);
  assert.equal(tercera.siguienteCursor, null);
  assert.deepEqual(tercera.solicitudes.map((s) => s.id), [sembradas[4].id]);

  const fueraDeRango = await casos.listarSolicitudesOperacion({ actor: OPERADOR, cursor: '10' });
  assert.deepEqual(fueraDeRango.solicitudes, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
  assert.equal(fueraDeRango.total, 5);

  const porDefecto = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
  assert.equal(porDefecto.solicitudes.length, 5);
  assert.equal(porDefecto.siguienteCursor, null);

  const conMaximo = await casos.listarSolicitudesOperacion({ actor: OPERADOR, limite: 100 });
  assert.equal(conMaximo.solicitudes.length, 5);
  assert.equal(conMaximo.total, 5);
});

test('los conteos incluyen las ofertas vencidas y no dependen de la tarea de vencimientos',
  async () => {
    const chofer = randomUUID();
    const { casos, reloj } = armar({
      candidatos: [candidato(chofer)],
      configuracion: { ofertaTtlMs: 10_000 },
    });
    const actorCliente = clienteDePrueba('conteos');
    const { solicitud } = await casos.crearSolicitud({ actor: actorCliente, datos: DATOS });

    const vigente = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
    assert.equal(vigente.solicitudes[0].ofertasEmitidas, 1);
    assert.equal(vigente.solicitudes[0].ofertasVigentes, 1);

    reloj.avanzar(10_001);
    const vencida = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
    assert.equal(vencida.solicitudes[0].ofertasEmitidas, 1);
    assert.equal(vencida.solicitudes[0].ofertasVigentes, 0);

    // Nadie corrió la tarea de vencimientos: la oferta sigue `ofrecida` y la cuenta por fecha.
    const { eventos } = await casos.listarEventos({ actor: actorCliente, solicitudId: solicitud.id });
    assert.equal(eventos.some((evento) => evento.tipo === 'oferta_vencida'), false);

    const resumen = await casos.procesarVencimientos();
    assert.equal(resumen.ofertasVencidas, 1);
    const despues = await casos.listarSolicitudesOperacion({ actor: OPERADOR });
    assert.equal(despues.solicitudes[0].ofertasEmitidas, 1);
    assert.equal(despues.solicitudes[0].ofertasVigentes, 0);
  });

test('filtra por el cliente principal de la solicitud', async () => {
  const { casos } = armar();
  const primero = clienteDePrueba('principal-uno');
  const segundo = clienteDePrueba('principal-dos');
  const { solicitud: propia } = await casos.crearSolicitud({ actor: primero, datos: DATOS });
  await casos.crearSolicitud({ actor: segundo, datos: DATOS });

  const resultado = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, clienteUsuarioId: primero.id,
  });
  assert.equal(resultado.total, 1);
  assert.equal(resultado.solicitudes[0].id, propia.id);
  assert.equal(resultado.solicitudes[0].clienteUsuarioId, primero.id);

  const sinCoincidencias = await casos.listarSolicitudesOperacion({
    actor: OPERADOR, clienteUsuarioId: randomUUID(),
  });
  assert.deepEqual(sinCoincidencias.solicitudes, []);
  assert.equal(sinCoincidencias.total, 0);
});

test('rechaza cursores, límites y estados inválidos con el código del contrato', async () => {
  const { casos } = armar();

  for (const cursor of ['no-es-un-numero', '-1', '1.5', '']) {
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: OPERADOR, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
      `cursor ${cursor}`,
    );
  }

  for (const limite of [0, 101, 2.5]) {
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: OPERADOR, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
      `límite ${limite}`,
    );
  }

  for (const estado of ['volando', '', null]) {
    await assert.rejects(
      casos.listarSolicitudesOperacion({ actor: OPERADOR, estado }),
      (error) => error.codigo === 'DATOS_INVALIDOS' && error.estadoHttp === 400,
      `estado ${estado}`,
    );
  }
});
