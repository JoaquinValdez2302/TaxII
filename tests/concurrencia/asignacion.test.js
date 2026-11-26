import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, crearUsuarioDirecto, peticion } from '../ayudas/app.js';

/**
 * Carreras obligatorias del enunciado original (Q-1 a Q-3 y Q-6) sobre la asignación de M5.
 * La estrategia bajo prueba es la del ADR 4: reservar en M3, reclamar en M5 y compensar.
 *
 * Los conductores se preparan por los casos de uso de dominio en lugar de por HTTP: el
 * objeto bajo prueba es la carrera, no el transporte, y así la suite corre en segundos.
 */

const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DOCUMENTO = { referencia: 'archivo-externo', venceEn: '2090-12-31' };
const CANTIDAD_CONDUCTORES = 50;

function patenteUnica(indice) {
  return `CC${String(indice).padStart(5, '0')}`;
}

async function administrador(app) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  return usuario;
}

async function pasajero(app) {
  return crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });
}

/** Conductor habilitado, disponible y con posición vigente sobre el origen. */
async function conductorDisponible(app, admin, indice, posicion = ORIGEN) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `chofer-${indice}-${randomUUID()}@test.local`, rol: 'chofer',
  });

  await app.casosConductores.crearOActualizarPerfil({
    actor: usuario, datos: { telefono: '+54 11 5555-0000' },
  });
  const { vehiculo } = await app.casosConductores.crearVehiculo({
    actor: usuario,
    datos: {
      tipo: 'auto', patente: patenteUnica(indice), marca: 'Fiat', modelo: 'Cronos',
      anio: 2021, capacidadPasajeros: 4, accesible: false,
    },
  });

  await app.casosConductores.actualizarDocumento({
    actor: usuario, tipo: 'licencia', datos: DOCUMENTO,
  });
  for (const tipo of ['seguro', 'cedula']) {
    await app.casosConductores.actualizarDocumento({
      actor: usuario, tipo, vehiculoId: vehiculo.id, datos: DOCUMENTO,
    });
  }

  await app.casosConductores.revisarConductor({
    actor: admin, usuarioId: usuario.id, estado: 'habilitado', motivo: 'Verificado para prueba',
  });
  await app.casosConductores.revisarVehiculo({
    actor: admin, vehiculoId: vehiculo.id, estado: 'habilitado', motivo: 'Verificado para prueba',
  });
  await app.casosConductores.establecerDisponibilidad({
    actor: usuario, datos: { conectado: true, disponible: true, vehiculoId: vehiculo.id },
  });
  await app.casosUbicacion.registrarPosicion({
    actor: usuario,
    datos: { latitud: posicion.latitud, longitud: posicion.longitud, exactitudMetros: 5 },
  });

  return usuario;
}

async function solicitudConOfertas(app, cliente, conductores) {
  const { solicitud } = await app.casosDespacho.crearSolicitud({
    actor: cliente,
    datos: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });

  const ofertas = [];
  for (const conductor of conductores) {
    const { ofertas: suyas } = await app.casosDespacho.listarOfertasDeConductor({
      actor: conductor,
    });
    if (suyas.length > 0) {
      ofertas.push({ conductor, oferta: suyas[0] });
    }
  }
  return { solicitud, ofertas };
}

function resultado(promesa) {
  return promesa.then(
    (valor) => ({ ok: true, valor }),
    (error) => ({ ok: false, codigo: error.codigo, estadoHttp: error.estadoHttp }),
  );
}

test(`Q-1: ${CANTIDAD_CONDUCTORES} conductores aceptan la misma solicitud y gana exactamente uno`,
  async (t) => {
    const app = await crearAppDePrueba({
      DESPACHO_OFERTAS_SIMULTANEAS: String(CANTIDAD_CONDUCTORES),
    });
    t.after(() => app.cerrar());

    const admin = await administrador(app);
    const cliente = await pasajero(app);
    const conductores = [];
    for (let indice = 0; indice < CANTIDAD_CONDUCTORES; indice += 1) {
      conductores.push(await conductorDisponible(app, admin, indice));
    }

    const { solicitud, ofertas } = await solicitudConOfertas(app, cliente, conductores);
    assert.equal(ofertas.length, CANTIDAD_CONDUCTORES, 'todos deben recibir una oferta');

    const respuestas = await Promise.all(ofertas.map(({ conductor, oferta }) => resultado(
      app.casosDespacho.responderOferta({
        actor: conductor, ofertaId: oferta.id, datos: { decision: 'aceptada' },
      }),
    )));

    const ganadores = respuestas.filter((respuesta) => respuesta.ok);
    const perdedores = respuestas.filter((respuesta) => !respuesta.ok);

    assert.equal(ganadores.length, 1, 'debe haber exactamente un ganador');
    assert.equal(perdedores.length, CANTIDAD_CONDUCTORES - 1);
    for (const perdedor of perdedores) {
      assert.ok(
        ['SOLICITUD_NO_DISPONIBLE', 'CONDUCTOR_NO_DISPONIBLE'].includes(perdedor.codigo),
        `rechazo inesperado: ${perdedor.codigo}`,
      );
      assert.equal(perdedor.estadoHttp, 409, 'el rechazo debe ser explícito y no un error genérico');
    }

    // El dato final, no sólo la ausencia de error.
    const { solicitud: finalizada } = await app.casosDespacho.obtenerSolicitud({
      actor: cliente, solicitudId: solicitud.id,
    });
    assert.equal(finalizada.estado, 'asignada');
    const ganador = ganadores[0].valor.solicitud.conductorUsuarioId;
    assert.equal(finalizada.conductorUsuarioId, ganador);

    const estados = [];
    for (const conductor of conductores) {
      const estado = await app.casosConductores.consultarEstadoOperativo({
        usuarioId: conductor.id,
      });
      estados.push(estado.estadoOperativo);
    }
    assert.equal(estados.filter((estado) => estado === 'ocupado').length, 1);
    assert.equal(
      estados.filter((estado) => estado === 'reservado').length, 0,
      'ningún conductor puede quedar reservado sin solicitud',
    );
    assert.equal(
      estados.filter((estado) => estado === 'disponible').length, CANTIDAD_CONDUCTORES - 1,
      'perder la carrera no debe sacar al conductor de turno',
    );

    const { eventos } = await app.casosDespacho.listarEventos({
      actor: cliente, solicitudId: solicitud.id,
    });
    assert.equal(eventos.filter((evento) => evento.tipo === 'solicitud_asignada').length, 1);
  });

test('Q-2: cancelación del cliente concurrente con la aceptación del conductor', async (t) => {
  const app = await crearAppDePrueba({ DESPACHO_OFERTAS_SIMULTANEAS: '5' });
  t.after(() => app.cerrar());

  const admin = await administrador(app);
  const conductores = [];
  for (let indice = 0; indice < 5; indice += 1) {
    conductores.push(await conductorDisponible(app, admin, 100 + indice));
  }

  // Se repite el escenario para cubrir los dos órdenes posibles de la carrera.
  for (let intento = 0; intento < 12; intento += 1) {
    const cliente = await pasajero(app);
    const { solicitud, ofertas } = await solicitudConOfertas(app, cliente, conductores);
    assert.ok(ofertas.length > 0);

    const [aceptacion, cancelacion] = await Promise.all([
      resultado(app.casosDespacho.responderOferta({
        actor: ofertas[0].conductor,
        ofertaId: ofertas[0].oferta.id,
        datos: { decision: 'aceptada' },
      })),
      resultado(app.casosDespacho.cancelarSolicitud({
        actor: cliente,
        solicitudId: solicitud.id,
        datos: { motivo: 'Cancelación durante la aceptación' },
      })),
    ]);

    const { solicitud: finalizada } = await app.casosDespacho.obtenerSolicitud({
      actor: cliente, solicitudId: solicitud.id,
    });

    // El estado final es siempre uno de los dos definidos por el dominio.
    assert.ok(
      ['asignada', 'cancelada'].includes(finalizada.estado),
      `estado terminal inesperado: ${finalizada.estado}`,
    );
    if (finalizada.estado === 'asignada') {
      assert.equal(aceptacion.ok, true);
      assert.equal(cancelacion.ok, false);
      assert.equal(cancelacion.codigo, 'SOLICITUD_NO_CANCELABLE');
    } else {
      assert.equal(cancelacion.ok, true);
    }

    // Invariante central: nunca queda un conductor ocupado sin solicitud asignada.
    for (const conductor of conductores) {
      const estado = await app.casosConductores.consultarEstadoOperativo({
        usuarioId: conductor.id,
      });
      if (['reservado', 'ocupado'].includes(estado.estadoOperativo)) {
        assert.equal(finalizada.estado, 'asignada');
        assert.equal(finalizada.conductorUsuarioId, conductor.id);
      }
    }

    // Se devuelven todos los conductores a disponible para el siguiente intento.
    for (const conductor of conductores) {
      const estado = await app.casosConductores.consultarEstadoOperativo({
        usuarioId: conductor.id,
      });
      if (estado.estadoOperativo !== 'disponible') {
        await app.casosConductores.liberar({ usuarioId: conductor.id });
        await app.casosConductores.establecerDisponibilidad({
          actor: { id: conductor.id, rol: 'chofer' },
          datos: { conectado: true, disponible: true, vehiculoId: estado.vehiculoActivoId },
        });
      }
    }
  }
});

/*
 * Con adaptadores en memoria la cancelación gana sistemáticamente la carrera anterior,
 * porque el camino de aceptación atraviesa más puntos de espera antes de reclamar la fila.
 * Los dos tests siguientes fijan de forma determinista cada orden posible, para que la
 * evidencia de Q-2 no dependa del entrelazado que produzca el adaptador de turno.
 */

test('Q-2 (orden A): si la cancelación llega primero, la aceptación posterior se rechaza',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const admin = await administrador(app);
    const conductor = await conductorDisponible(app, admin, 400);
    const cliente = await pasajero(app);
    const { solicitud, ofertas } = await solicitudConOfertas(app, cliente, [conductor]);

    await app.casosDespacho.cancelarSolicitud({
      actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Cancelo antes de que acepte' },
    });

    const respuesta = await resultado(app.casosDespacho.responderOferta({
      actor: conductor, ofertaId: ofertas[0].oferta.id, datos: { decision: 'aceptada' },
    }));

    // La cancelación descarta las ofertas pendientes, así que la respuesta tardía se detiene
    // en la verificación de la oferta y nunca llega a mirar el estado de la solicitud.
    // `SOLICITUD_NO_DISPONIBLE` corresponde al caso verdaderamente concurrente, donde la
    // oferta sigue vigente cuando el conductor responde (es el rechazo que mide Q-1).
    assert.equal(respuesta.ok, false);
    assert.equal(respuesta.codigo, 'OFERTA_NO_VIGENTE');
    assert.equal(respuesta.estadoHttp, 409);

    const estado = await app.casosConductores.consultarEstadoOperativo({
      usuarioId: conductor.id,
    });
    assert.equal(estado.estadoOperativo, 'disponible', 'el conductor no debe quedar reservado');
  });

test('Q-2 (orden B): si la aceptación llega primero, la cancelación libera al conductor',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const admin = await administrador(app);
    const conductor = await conductorDisponible(app, admin, 500);
    const cliente = await pasajero(app);
    const { solicitud, ofertas } = await solicitudConOfertas(app, cliente, [conductor]);

    await app.casosDespacho.responderOferta({
      actor: conductor, ofertaId: ofertas[0].oferta.id, datos: { decision: 'aceptada' },
    });

    const cancelacion = await app.casosDespacho.cancelarSolicitud({
      actor: cliente, solicitudId: solicitud.id, datos: { motivo: 'Cancelo con conductor asignado' },
    });

    assert.equal(cancelacion.solicitud.estado, 'cancelada');

    const estado = await app.casosConductores.consultarEstadoOperativo({
      usuarioId: conductor.id,
    });
    assert.ok(
      ['no_disponible', 'disponible'].includes(estado.estadoOperativo),
      `el conductor no puede quedar ocupado: ${estado.estadoOperativo}`,
    );
  });

test('al aceptar, las ofertas pendientes de ese conductor en otras solicitudes se descartan',
  async (t) => {
    // Un conductor ocupado ya no puede tomar las ofertas que tenga en otras solicitudes. Si se
    // las deja vivas, esas solicitudes esperan a que venzan por TTL antes de ser reofertadas,
    // aunque desde el momento de la aceptación se sabe que no van a prosperar. En la medición
    // de carga eso era la diferencia entre reofertar a los 5 segundos o a los 30.
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const admin = await administrador(app);
    const conductor = await conductorDisponible(app, admin, 300);
    const primerCliente = await pasajero(app);
    const segundoCliente = await pasajero(app);

    // Las dos solicitudes ofertan al mismo conductor, que es el único disponible.
    const primera = await solicitudConOfertas(app, primerCliente, [conductor]);
    const segunda = await solicitudConOfertas(app, segundoCliente, [conductor]);
    assert.equal(primera.ofertas.length, 1);
    assert.equal(segunda.ofertas.length, 1);

    const pendiente = segunda.ofertas[0].oferta;
    assert.equal(pendiente.estado, 'ofrecida');

    await app.casosDespacho.responderOferta({
      actor: conductor,
      ofertaId: primera.ofertas[0].oferta.id,
      datos: { decision: 'aceptada' },
    });

    // La oferta de la segunda solicitud ya no puede seguir vigente.
    const { ofertas: vigentes } = await app.casosDespacho.listarOfertasDeConductor({
      actor: conductor,
    });
    const sigueOfrecida = vigentes.some(
      (oferta) => oferta.id === pendiente.id && oferta.estado === 'ofrecida',
    );
    assert.equal(sigueOfrecida, false, 'la oferta pendiente debió quedar descartada');

    // Y la segunda solicitud sigue buscando, lista para una ronda nueva.
    const { solicitud: segundaFinal } = await app.casosDespacho.obtenerSolicitud({
      actor: segundoCliente, solicitudId: segunda.solicitud.id,
    });
    assert.equal(segundaFinal.estado, 'buscando');
  });

test('Q-3: un conductor con una solicitud asignada no puede aceptar otra', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await administrador(app);
  const conductor = await conductorDisponible(app, admin, 200);
  const primerCliente = await pasajero(app);
  const segundoCliente = await pasajero(app);

  const primera = await solicitudConOfertas(app, primerCliente, [conductor]);
  await app.casosDespacho.responderOferta({
    actor: conductor,
    ofertaId: primera.ofertas[0].oferta.id,
    datos: { decision: 'aceptada' },
  });

  // La segunda solicitud ni siquiera debe ofertarle: ya no es candidato elegible.
  const segunda = await solicitudConOfertas(app, segundoCliente, [conductor]);
  assert.equal(segunda.ofertas.length, 0);

  // Y si se fuerza una oferta vieja, la reserva en M3 lo rechaza.
  const estado = await app.casosConductores.consultarEstadoOperativo({ usuarioId: conductor.id });
  assert.equal(estado.estadoOperativo, 'ocupado');

  const reservaForzada = await app.casosConductores.reservar({ usuarioId: conductor.id });
  assert.equal(reservaForzada, false);
});

test('Q-6: la misma Idempotency-Key sobre la aceptación produce un solo efecto', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await administrador(app);
  const conductor = await conductorDisponible(app, admin, 300);
  const cliente = await pasajero(app);

  const loginConductor = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: conductor.email, contrasena: 'Password123!' },
  });
  const tokenConductor = loginConductor.cuerpo.tokens.acceso;

  const { ofertas } = await solicitudConOfertas(app, cliente, [conductor]);
  assert.equal(ofertas.length, 1);
  const ruta = `/despacho/ofertas/${ofertas[0].oferta.id}/respuesta`;
  const clave = `aceptacion-${randomUUID()}`;

  const primera = await peticion(app.baseUrl, ruta, {
    method: 'POST', token: tokenConductor,
    headers: { 'idempotency-key': clave }, body: { decision: 'aceptada' },
  });
  const repetida = await peticion(app.baseUrl, ruta, {
    method: 'POST', token: tokenConductor,
    headers: { 'idempotency-key': clave }, body: { decision: 'aceptada' },
  });

  assert.equal(primera.estado, 200);
  assert.equal(repetida.estado, 200);
  assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetida.cuerpo, primera.cuerpo);

  const estado = await app.casosConductores.consultarEstadoOperativo({ usuarioId: conductor.id });
  assert.equal(estado.estadoOperativo, 'ocupado');
});

test('Q-6: dos solicitudes simultáneas del mismo cliente dejan una sola activa', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const cliente = await pasajero(app);
  const datos = { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 };

  const respuestas = await Promise.all([
    resultado(app.casosDespacho.crearSolicitud({ actor: cliente, datos })),
    resultado(app.casosDespacho.crearSolicitud({ actor: cliente, datos })),
  ]);

  const creadas = respuestas.filter((respuesta) => respuesta.ok);
  assert.equal(creadas.length, 1);
  assert.equal(respuestas.find((respuesta) => !respuesta.ok).codigo, 'SOLICITUD_ACTIVA');

  const { solicitudes } = await app.casosDespacho.listarSolicitudesDeCliente({ actor: cliente });
  assert.equal(solicitudes.filter((solicitud) => solicitud.estado === 'buscando').length, 1);
});
