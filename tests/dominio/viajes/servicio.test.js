import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosViajes } from '../../../src/dominio/viajes/servicio.js';
import { crearRepositorioViajesMemoria } from '../../../src/infra/memoria/viajes/repositorioViajesMemoria.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { crearBusEventosMemoria } from '../../../src/infra/viajes/busEventosMemoria.js';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { crearPasarelaPagosSimulada } from '../../../src/infra/tarifas/pasarelaPagosSimulada.js';
import { TRANSICIONES } from '../../../src/dominio/viajes/modelos.js';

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

function armar({
  graciaCancelacionMs = 120_000, intentosCodigoMaximos = 5, sinMapas = false,
  servicioTarifasReemplazo = null,
} = {}) {
  const reloj = relojControlable();
  const repositorio = crearRepositorioViajesMemoria();
  const busEventos = crearBusEventosMemoria();

  const cliente = { id: randomUUID(), rol: 'pasajero' };
  const conductor = { id: randomUUID(), rol: 'chofer' };
  const operador = { id: randomUUID(), rol: 'operador' };
  const solicitudId = randomUUID();
  const vehiculoId = randomUUID();

  const liberados = [];
  const reaperturas = [];
  const completadas = [];
  const cancelaciones = [];

  const servicioDespacho = {
    async obtenerAsignacion({ solicitudId: pedido }) {
      if (pedido !== solicitudId) return null;
      return {
        solicitudId,
        clienteUsuarioId: cliente.id,
        conductorUsuarioId: conductor.id,
        vehiculoId,
        origen: ORIGEN,
        destino: DESTINO,
        estimacion: { distanciaMetros: 2_100, duracionSegundos: 420 },
        asignadaEn: reloj.ahora(),
      };
    },
    async reabrirSolicitud(datos) {
      reaperturas.push(datos);
      return { solicitud: { id: datos.solicitudId, estado: 'buscando' }, ofertasEmitidas: 1 };
    },
    async completarSolicitud(datos) {
      completadas.push(datos);
      return { id: datos.solicitudId, estado: 'completada' };
    },
    async cancelarSolicitudDesdeViaje(datos) {
      cancelaciones.push(datos);
      return { id: datos.solicitudId, estado: 'cancelada' };
    },
  };

  const servicioConductores = {
    async liberar({ usuarioId }) {
      liberados.push(usuarioId);
      return true;
    },
    async obtenerCapacidadVehiculo() {
      return 4;
    },
  };

  const servicioMapas = sinMapas ? null : {
    async estimarRuta() {
      return { distanciaMetros: 1_500, duracionSegundos: 300 };
    },
  };

  // M7 real: M6 usa los métodos del puerto `ServicioTarifas`. El repositorio de órdenes y la
  // pasarela simulada permiten registrar el cargo de cancelación como orden (corte 4a); como
  // el fixture no carga medios de pago, la orden queda `pendiente` con `SIN_METODO_PAGO`.
  const repositorioOrdenes = crearRepositorioOrdenesMemoria();
  const servicioTarifas = servicioTarifasReemplazo ?? crearServicioTarifas({
    repositorio: crearRepositorioTarifasMemoria(),
    repositorioOrdenes,
    pasarelaPagos: crearPasarelaPagosSimulada(),
    servicioMapas,
    reloj,
    cotizacionTtlMs: 600_000,
  });

  const casos = crearCasosViajes({
    repositorio,
    servicioDespacho,
    servicioConductores,
    servicioTarifas,
    servicioMapas,
    busEventos,
    reloj,
    configuracion: {
      graciaCancelacionMs,
      intentosCodigoMaximos,
      compartidoDesvioMaximoM: 2_000,
      compartidoDemoraMaximaS: 600,
    },
  });

  return {
    casos, repositorio, busEventos, reloj, servicioDespacho, repositorioOrdenes,
    cliente, conductor, operador, solicitudId, liberados, reaperturas,
    completadas, cancelaciones,
  };
}

async function viajeCreado(contexto) {
  const { viaje } = await contexto.casos.crearViaje({
    actor: contexto.conductor,
    datos: { solicitudId: contexto.solicitudId },
  });
  return viaje;
}

async function hastaEnCurso(contexto) {
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  const { codigoVerificacion } = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion },
  });
  return viaje;
}

test('RF-6.1: la tabla de transiciones es la única fuente de verdad del ciclo de vida', () => {
  assert.deepEqual(TRANSICIONES.arribar.desde, ['asignado']);
  assert.equal(TRANSICIONES.arribar.hacia, 'arribado');
  assert.deepEqual(TRANSICIONES.iniciar.desde, ['arribado']);
  assert.deepEqual(TRANSICIONES.finalizar.desde, ['en_curso']);
  // Sólo la operación puede cancelar un viaje ya en curso.
  assert.ok(TRANSICIONES.cancelarOperador.desde.includes('en_curso'));
  assert.ok(!TRANSICIONES.cancelarCliente.desde.includes('en_curso'));
  assert.ok(!TRANSICIONES.cancelarConductor.desde.includes('en_curso'));
});

test('RF-6.1: el viaje nace asignado desde una asignación de despacho', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  assert.equal(viaje.estado, 'asignado');
  assert.equal(viaje.solicitudId, contexto.solicitudId);
  assert.equal(viaje.clienteUsuarioId, contexto.cliente.id);
  assert.equal(viaje.conductorUsuarioId, contexto.conductor.id);
  assert.equal(viaje.codigoEmitido, false);
  assert.equal(viaje.recorrido, null);
});

test('RF-6.1: crear el viaje es idempotente respecto de la solicitud', async () => {
  const contexto = armar();
  const primero = await viajeCreado(contexto);
  const { viaje: segundo, reutilizado } = await contexto.casos.crearViaje({
    actor: contexto.conductor, datos: { solicitudId: contexto.solicitudId },
  });

  assert.equal(reutilizado, true);
  assert.equal(segundo.id, primero.id);
});

test('RF-6.1: sin asignación en despacho no se puede abrir un viaje', async () => {
  const contexto = armar();
  await assert.rejects(
    () => contexto.casos.crearViaje({
      actor: contexto.conductor, datos: { solicitudId: randomUUID() },
    }),
    (error) => error.codigo === 'ASIGNACION_NO_ENCONTRADA' && error.estadoHttp === 404,
  );
});

test('RF-6.1: un conductor ajeno a la asignación no puede abrir el viaje', async () => {
  const contexto = armar();
  await assert.rejects(
    () => contexto.casos.crearViaje({
      actor: { id: randomUUID(), rol: 'chofer' },
      datos: { solicitudId: contexto.solicitudId },
    }),
    (error) => error.codigo === 'ASIGNACION_AJENA' && error.estadoHttp === 403,
  );
});

test('RF-6.3: el conductor asignado declara el arribo', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const { viaje: arribado } = await contexto.casos.declararArribo({
    actor: contexto.conductor, viajeId: viaje.id,
  });

  assert.equal(arribado.estado, 'arribado');
  assert.ok(arribado.arribadoEn);
});

test('RF-6.3: un conductor ajeno no puede declarar el arribo', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.declararArribo({
      actor: { id: randomUUID(), rol: 'chofer' }, viajeId: viaje.id,
    }),
    (error) => error.codigo === 'VIAJE_AJENO' && error.estadoHttp === 403,
  );
});

test('RF-6.3: no se puede arribar dos veces', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });

  await assert.rejects(
    () => contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA' && error.estadoHttp === 409,
  );
});

test('RF-6.4: el inicio exige arribo previo', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion: '123456' },
    }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA',
  );
});

test('RF-6.4: sólo el cliente del viaje puede emitir el código', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.emitirCodigoVerificacion({
      actor: contexto.conductor, viajeId: viaje.id,
    }),
    (error) => error.codigo === 'USUARIO_NO_ES_CONDUCTOR' || error.codigo === 'USUARIO_NO_ES_CLIENTE',
  );

  await assert.rejects(
    () => contexto.casos.emitirCodigoVerificacion({
      actor: { id: randomUUID(), rol: 'pasajero' }, viajeId: viaje.id,
    }),
    (error) => error.codigo === 'VIAJE_AJENO' && error.estadoHttp === 403,
  );
});

test('RF-6.4: el código se entrega una sola vez y nunca vuelve a aparecer', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const emision = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.match(emision.codigoVerificacion, /^\d{6}$/);
  assert.equal(emision.viaje.codigoEmitido, true);
  assert.equal(emision.viaje.codigoVerificacion, undefined);

  const consulta = await contexto.casos.obtenerViaje({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.equal(consulta.viaje.codigoVerificacion, undefined);
  assert.equal(consulta.viaje.codigoEmitido, true);
});

test('RF-6.4: el conductor no puede iniciar si el cliente no emitió el código', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });

  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion: '123456' },
    }),
    (error) => error.codigo === 'CODIGO_NO_EMITIDO' && error.estadoHttp === 409,
  );
});

test('RF-6.4: el código correcto inicia el viaje y queda consumido', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  const { codigoVerificacion } = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  const { viaje: iniciado } = await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion },
  });
  assert.equal(iniciado.estado, 'en_curso');
  assert.ok(iniciado.iniciadoEn);

  // Un solo uso: el mismo código ya no sirve.
  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion },
    }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA',
  );
});

test('RF-6.4: una emisión nueva invalida el código anterior', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });

  const primera = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const segunda = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.notEqual(primera.codigoVerificacion, segunda.codigoVerificacion);

  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor,
      viajeId: viaje.id,
      datos: { codigoVerificacion: primera.codigoVerificacion },
    }),
    (error) => error.codigo === 'CODIGO_VERIFICACION_INVALIDO',
  );

  const { viaje: iniciado } = await contexto.casos.iniciarViaje({
    actor: contexto.conductor,
    viajeId: viaje.id,
    datos: { codigoVerificacion: segunda.codigoVerificacion },
  });
  assert.equal(iniciado.estado, 'en_curso');
});

test('RF-6.4: el inicio se bloquea al agotar los intentos y el cliente lo desbloquea', async () => {
  const contexto = armar({ intentosCodigoMaximos: 3 });
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  const emision = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const incorrecto = emision.codigoVerificacion === '000000' ? '111111' : '000000';

  for (let intento = 1; intento <= 2; intento += 1) {
    await assert.rejects(
      () => contexto.casos.iniciarViaje({
        actor: contexto.conductor, viajeId: viaje.id,
        datos: { codigoVerificacion: incorrecto },
      }),
      (error) => error.codigo === 'CODIGO_VERIFICACION_INVALIDO',
    );
  }

  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id,
      datos: { codigoVerificacion: incorrecto },
    }),
    (error) => error.codigo === 'INICIO_BLOQUEADO' && error.estadoHttp === 409,
  );

  // Ni siquiera el código correcto sirve mientras está bloqueado.
  await assert.rejects(
    () => contexto.casos.iniciarViaje({
      actor: contexto.conductor, viajeId: viaje.id,
      datos: { codigoVerificacion: emision.codigoVerificacion },
    }),
    (error) => error.codigo === 'INICIO_BLOQUEADO',
  );

  // El cliente, no el conductor, es quien desbloquea.
  const nueva = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const { viaje: iniciado } = await contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id,
    datos: { codigoVerificacion: nueva.codigoVerificacion },
  });
  assert.equal(iniciado.estado, 'en_curso');
});

test('RF-6.5: la finalización registra recorrido y libera al conductor', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);
  contexto.reloj.avanzar(600_000);

  const { viaje: finalizado } = await contexto.casos.finalizarViaje({
    actor: contexto.conductor,
    viajeId: viaje.id,
    datos: { distanciaMetros: 2_450, observaciones: 'Sin novedades' },
  });

  assert.equal(finalizado.estado, 'finalizado');
  assert.equal(finalizado.recorrido.distanciaMetros, 2_450);
  assert.equal(finalizado.recorrido.duracionSegundos, 600);
  assert.equal(finalizado.recorrido.observaciones, 'Sin novedades');
  assert.deepEqual(contexto.liberados, [contexto.conductor.id]);
  assert.deepEqual(contexto.completadas, [{ solicitudId: contexto.solicitudId }]);
});

test('RF-6.5: finalizar no falla si la solicitud ya estaba cerrada', async () => {
  const contexto = armar();
  contexto.servicioDespacho.completarSolicitud = async () => null;
  const viaje = await hastaEnCurso(contexto);

  const { viaje: finalizado } = await contexto.casos.finalizarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { distanciaMetros: 1_000 },
  });

  assert.equal(finalizado.estado, 'finalizado');
});

test('RF-6.6: cancelar no falla si la solicitud ya estaba cerrada', async () => {
  const contexto = armar();
  contexto.servicioDespacho.cancelarSolicitudDesdeViaje = async () => null;
  const viaje = await viajeCreado(contexto);

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Ya no lo necesito' },
  });

  assert.equal(cancelado.estado, 'cancelado');
});

test('RF-6.5: no se puede finalizar un viaje que no está en curso', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.finalizarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { distanciaMetros: 100 },
    }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA',
  );
});

test('RF-6.5: la distancia recorrida se valida', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);

  await assert.rejects(
    () => contexto.casos.finalizarViaje({
      actor: contexto.conductor, viajeId: viaje.id, datos: { distanciaMetros: -5 },
    }),
    (error) => error.codigo === 'DATO_VIAJE_INVALIDO' && error.estadoHttp === 400,
  );
});

test('RF-6.6: dentro de la ventana de gracia la cancelación del cliente no tiene cargo', async () => {
  const contexto = armar({ graciaCancelacionMs: 120_000 });
  const viaje = await viajeCreado(contexto);
  contexto.reloj.avanzar(30_000);

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Cambié de planes' },
  });

  assert.equal(cancelado.estado, 'cancelado');
  assert.equal(cancelado.canceladoPor, 'cliente');
  assert.equal(cancelado.cargoCancelacion.aplica, false);
  assert.equal(cancelado.cargoCancelacion.importe, 0);
  assert.deepEqual(contexto.liberados, [contexto.conductor.id]);
  assert.deepEqual(contexto.cancelaciones, [{
    solicitudId: contexto.solicitudId,
    motivo: 'Cambié de planes',
    actorUsuarioId: contexto.cliente.id,
    origen: 'cliente',
  }]);
});

test('RF-6.6: fuera de la ventana de gracia se registra el cargo y su origen', async () => {
  const contexto = armar({ graciaCancelacionMs: 60_000 });
  const viaje = await viajeCreado(contexto);
  contexto.reloj.avanzar(90_000);

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Ya no lo necesito' },
  });

  assert.equal(cancelado.cargoCancelacion.aplica, true);
  assert.ok(cancelado.cargoCancelacion.importe > 0);
  assert.equal(cancelado.cargoCancelacion.moneda, 'ARS');
  assert.equal(cancelado.cargoCancelacion.origen, 'tarifas');

  // El cargo se registró como una orden de cancelación, sin conductor ni liquidación.
  const [orden] = await contexto.repositorioOrdenes.listarPorViaje({ viajeId: viaje.id });
  assert.equal(orden.id, cancelado.cargoCancelacion.ordenId);
  assert.equal(orden.tipo, 'cancelacion');
  assert.equal(orden.usuarioId, contexto.cliente.id);
  assert.equal(orden.conductorUsuarioId, null);
  assert.equal(cancelado.cargoCancelacion.estado, 'pendiente');
  assert.equal(orden.motivoEstado, 'SIN_METODO_PAGO');
});

test('RF-6.6 y RF-7.4: la cancelación se completa aunque M7 no registre el cargo', async () => {
  // M7 caído: el puerto lanza y M6 no puede impedir la cancelación del viaje. El snapshot
  // queda marcado para conciliar (reintentar el cargo o pagar la orden) y no inventa importe.
  const contexto = armar({
    graciaCancelacionMs: 0,
    servicioTarifasReemplazo: {
      async registrarCargoCancelacion() {
        throw new Error('M7 caído');
      },
    },
  });
  const viaje = await viajeCreado(contexto);
  contexto.reloj.avanzar(1_000);

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Cancelo sin M7' },
  });

  assert.equal(cancelado.estado, 'cancelado');
  assert.equal(cancelado.canceladoPor, 'cliente');
  assert.deepEqual(cancelado.cargoCancelacion, {
    aplica: true,
    motivo: 'No hay ventana de gracia configurada.',
    importe: null,
    moneda: null,
    origen: 'no-disponible',
    ordenId: null,
    estado: null,
  });
  assert.equal(contexto.cancelaciones.length, 1);
  assert.deepEqual(contexto.liberados, [contexto.conductor.id]);
});

test('RF-6.6: una gracia de cero significa sin gracia, no una ventana de un instante', async () => {
  // Sin este caso, cancelar en el mismo milisegundo que la creación quedaba sin cargo y el
  // resultado dependía de la velocidad de ejecución.
  const contexto = armar({ graciaCancelacionMs: 0 });
  const viaje = await viajeCreado(contexto);

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Cancelo de inmediato' },
  });

  assert.equal(cancelado.cargoCancelacion.aplica, true);
  assert.ok(cancelado.cargoCancelacion.importe > 0);
});

test('RF-6.6: cancelar después del arribo siempre genera cargo', async () => {
  const contexto = armar({ graciaCancelacionMs: 3_600_000 });
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });

  const { viaje: cancelado } = await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Me arrepentí' },
  });

  assert.equal(cancelado.cargoCancelacion.aplica, true);
  assert.match(cancelado.cargoCancelacion.motivo, /arribado/i);
});

test('RF-6.6: el cliente no puede cancelar un viaje en curso', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);

  await assert.rejects(
    () => contexto.casos.cancelarPorCliente({
      actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Quiero bajarme' },
    }),
    (error) => error.codigo === 'TRANSICION_NO_PERMITIDA' && error.estadoHttp === 409,
  );
});

test('RF-6.6: el operador sí puede cancelar un viaje en curso', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);

  const { viaje: cancelado } = await contexto.casos.cancelarPorOperador({
    actor: contexto.operador, viajeId: viaje.id, datos: { motivo: 'Incidente en la vía' },
  });

  assert.equal(cancelado.estado, 'cancelado');
  assert.equal(cancelado.canceladoPor, 'operador');
  assert.equal(cancelado.cargoCancelacion.aplica, false);
  assert.equal(contexto.cancelaciones.length, 1);
  assert.equal(contexto.cancelaciones[0].origen, 'operador');
  assert.equal(contexto.cancelaciones[0].actorUsuarioId, contexto.operador.id);
});

test('RF-6.6: el motivo de cancelación es obligatorio', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.cancelarPorCliente({
      actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'no' },
    }),
    (error) => error.codigo === 'DATO_VIAJE_INVALIDO',
  );
});

test('RF-6.7: la cancelación del conductor devuelve la solicitud al despacho', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const resultado = await contexto.casos.cancelarPorConductor({
    actor: contexto.conductor, viajeId: viaje.id, datos: { motivo: 'Se me rompió el auto' },
  });

  assert.equal(resultado.viaje.estado, 'cancelado');
  assert.equal(resultado.viaje.canceladoPor, 'conductor');
  assert.equal(resultado.viaje.cargoCancelacion.aplica, false);
  assert.equal(resultado.solicitudReabierta, true);
  assert.equal(contexto.reaperturas.length, 1);
  assert.equal(contexto.reaperturas[0].solicitudId, contexto.solicitudId);
  assert.equal(contexto.cancelaciones.length, 0, 'la reapertura no debe cerrar la solicitud');
  assert.deepEqual(contexto.liberados, [contexto.conductor.id]);
});

test('RF-6.7: un viaje cancelado por el operador en curso no vuelve al despacho', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);

  await contexto.casos.cancelarPorOperador({
    actor: contexto.operador, viajeId: viaje.id, datos: { motivo: 'Corte de calle' },
  });

  assert.equal(contexto.reaperturas.length, 0);
  assert.equal(contexto.cancelaciones.length, 1);
  assert.equal(contexto.cancelaciones[0].origen, 'operador');
});

test('RF-6.8: el historial conserva estados, actores, fechas y motivos', async () => {
  const contexto = armar();
  const viaje = await hastaEnCurso(contexto);
  await contexto.casos.finalizarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { distanciaMetros: 2_000 },
  });

  const { transiciones } = await contexto.casos.listarTransiciones({
    actor: contexto.cliente, viajeId: viaje.id,
  });

  assert.deepEqual(transiciones.map((t) => t.tipo), [
    'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'viaje_iniciado', 'viaje_finalizado',
  ]);
  assert.deepEqual(transiciones.map((t) => t.secuencia), [1, 2, 3, 4, 5]);
  assert.equal(transiciones[0].estadoAnterior, null);
  assert.equal(transiciones[1].estadoAnterior, 'asignado');
  assert.equal(transiciones[1].estadoNuevo, 'arribado');
  assert.equal(transiciones[1].actorUsuarioId, contexto.conductor.id);
  assert.equal(transiciones[2].actorUsuarioId, contexto.cliente.id);
});

test('RF-6.8: el historial registra los intentos fallidos de inicio', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });
  const emision = await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  const incorrecto = emision.codigoVerificacion === '000000' ? '111111' : '000000';

  await assert.rejects(() => contexto.casos.iniciarViaje({
    actor: contexto.conductor, viajeId: viaje.id, datos: { codigoVerificacion: incorrecto },
  }));

  const { transiciones } = await contexto.casos.listarTransiciones({
    actor: contexto.operador, viajeId: viaje.id,
  });
  const fallido = transiciones.find((t) => t.tipo === 'intento_fallido');
  assert.ok(fallido);
  assert.equal(fallido.datos.intentos, 1);
  assert.equal(fallido.estadoAnterior, fallido.estadoNuevo);
});

test('RF-6.2: sólo las partes y la operación acceden al viaje', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  for (const actor of [contexto.cliente, contexto.conductor, contexto.operador]) {
    const { viaje: visto } = await contexto.casos.obtenerViaje({ actor, viajeId: viaje.id });
    assert.equal(visto.id, viaje.id);
  }

  await assert.rejects(
    () => contexto.casos.obtenerViaje({
      actor: { id: randomUUID(), rol: 'pasajero' }, viajeId: viaje.id,
    }),
    (error) => error.codigo === 'VIAJE_AJENO' && error.estadoHttp === 403,
  );
});

test('RF-6.2: el viaje activo se resuelve por rol', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  const vistaCliente = await contexto.casos.obtenerViajeActivo({ actor: contexto.cliente });
  const vistaConductor = await contexto.casos.obtenerViajeActivo({ actor: contexto.conductor });
  assert.equal(vistaCliente.viaje.id, viaje.id);
  assert.equal(vistaConductor.viaje.id, viaje.id);

  await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Ya no viajo' },
  });

  const despues = await contexto.casos.obtenerViajeActivo({ actor: contexto.cliente });
  assert.equal(despues.viaje, null);
});

test('un viaje inexistente devuelve 404', async () => {
  const contexto = armar();
  await assert.rejects(
    () => contexto.casos.obtenerViaje({ actor: contexto.operador, viajeId: randomUUID() }),
    (error) => error.codigo === 'VIAJE_NO_ENCONTRADO' && error.estadoHttp === 404,
  );
});

test('SSE: la suscripción entrega snapshot, lo perdido y el flujo vivo', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  await contexto.casos.declararArribo({ actor: contexto.conductor, viajeId: viaje.id });

  const recibidos = [];
  const suscripcion = await contexto.casos.suscribirse({
    actor: contexto.cliente,
    viajeId: viaje.id,
    desdeSecuencia: 1,
    escucha: (evento) => recibidos.push(evento),
  });

  // El snapshot refleja el estado al momento de conectarse.
  assert.equal(suscripcion.viaje.estado, 'arribado');
  // Lo perdido es todo lo posterior a la secuencia informada.
  assert.deepEqual(suscripcion.perdidos.map((e) => e.id), [2]);
  assert.equal(suscripcion.perdidos[0].tipo, 'conductor_arribo');

  await contexto.casos.emitirCodigoVerificacion({
    actor: contexto.cliente, viajeId: viaje.id,
  });
  assert.deepEqual(recibidos.map((e) => e.tipo), ['codigo_emitido']);
  assert.equal(recibidos[0].id, 3);

  suscripcion.cancelar();
  await contexto.casos.cancelarPorCliente({
    actor: contexto.cliente, viajeId: viaje.id, datos: { motivo: 'Cancelo el viaje' },
  });
  assert.equal(recibidos.length, 1, 'tras cancelar la suscripción no llegan más eventos');
});

test('SSE: un tercero no puede suscribirse al viaje', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.suscribirse({
      actor: { id: randomUUID(), rol: 'pasajero' },
      viajeId: viaje.id,
      escucha: () => {},
    }),
    (error) => error.codigo === 'VIAJE_AJENO' && error.estadoHttp === 403,
  );
});

test('SSE: un suscriptor que falla no interrumpe la transición ni a los demás', async () => {
  const contexto = armar();
  const viaje = await viajeCreado(contexto);
  const sanos = [];

  await contexto.casos.suscribirse({
    actor: contexto.cliente,
    viajeId: viaje.id,
    escucha: () => { throw new Error('suscriptor roto'); },
  });
  await contexto.casos.suscribirse({
    actor: contexto.operador,
    viajeId: viaje.id,
    escucha: (evento) => sanos.push(evento),
  });

  const { viaje: arribado } = await contexto.casos.declararArribo({
    actor: contexto.conductor, viajeId: viaje.id,
  });

  assert.equal(arribado.estado, 'arribado');
  assert.equal(sanos.length, 1);
});


test('VC: sin servicio de mapas la incorporación responde MAPAS_NO_DISPONIBLE', async () => {
  const contexto = armar({ sinMapas: true });
  const viaje = await viajeCreado(contexto);

  await assert.rejects(
    () => contexto.casos.cotizarIncorporacion({
      actor: { id: randomUUID(), rol: 'pasajero' },
      viajeId: viaje.id,
      datos: { origen: ORIGEN, destino: DESTINO },
    }),
    (error) => error.codigo === 'MAPAS_NO_DISPONIBLE' && error.estadoHttp === 409,
  );
});
