import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };

test('M6: la cancelación del cliente usa el importe de M7 con los parámetros sembrados',
  async (t) => {
    const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '0' });
    t.after(() => app.cerrar());

    const { parametros } = await app.casosTarifas.obtenerParametros();
    assert.equal(parametros.version, 1);
    assert.equal(parametros.cargoCancelacion.base, 500);
    assert.equal(parametros.moneda, 'ARS');

    const { cliente, viaje } = await viajeAsignado(app);
    const kilometros = viaje.estimacion.distanciaMetros / 1_000;
    const esperadoCentavos = Math.min(50_000 + Math.round(5_000 * kilometros), 300_000);

    const cancelacion = await peticion(app.baseUrl,
      `/viajes/${viaje.id}/cancelacion-cliente`, {
        method: 'POST', token: cliente.token, body: { motivo: 'Conseguí otro transporte' },
      });
    assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));

    const cargo = cancelacion.cuerpo.viaje.cargoCancelacion;
    assert.equal(cargo.aplica, true);
    assert.equal(cargo.origen, 'tarifas');
    assert.equal(cargo.moneda, 'ARS');
    assert.equal(cargo.importe, esperadoCentavos / 100);
    // El cargo se registró como orden: el snapshot publica el identificador y su estado.
    assert.match(cargo.ordenId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(cargo.estado, 'pendiente');

    // Se mantienen los importes históricos: 500 de base y 50 por kilómetro.
    assert.ok(cargo.importe >= 500);
    assert.ok(cargo.importe < 3_000);

    const ordenes = await app.repositorios.ordenes.listarPorViaje({ viajeId: viaje.id });
    assert.equal(ordenes.length, 1);
    const [orden] = ordenes;
    assert.equal(orden.id, cargo.ordenId);
    assert.equal(orden.tipo, 'cancelacion');
    assert.equal(orden.usuarioId, cliente.usuario.id);
    // Un cargo de cancelación no se liquida: no hay conductor asociado.
    assert.equal(orden.conductorUsuarioId, null);
    assert.equal(orden.importeCentavos, esperadoCentavos);
    assert.equal(orden.motivoEstado, 'SIN_METODO_PAGO');
    assert.equal(orden.detalle.versionParametros, 1);
    assert.equal(orden.detalle.motivo, cargo.motivo);

    // Un reintento del cierre es idempotente: misma orden y sin un segundo cobro.
    const repetido = await app.casosTarifas.registrarCargoCancelacion({
      viaje,
      motivo: cargo.motivo,
    });
    assert.equal(repetido.ordenId, cargo.ordenId);
    assert.equal(repetido.estado, 'pendiente');
    assert.equal((await app.repositorios.ordenes.listarPorViaje({ viajeId: viaje.id })).length, 1);

    const directo = await app.casosTarifas.calcularCargoCancelacion({
      viaje,
      motivo: 'El conductor ya había arribado al punto de retiro.',
    });
    assert.equal(directo.origen, 'tarifas');
    assert.equal(directo.importe, esperadoCentavos / 100);
    assert.equal(directo.detalle.versionParametros, 1);
  });

test('M6: la cotización e incorporación compartidas usan el reparto de M7', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { viaje } = await viajeAsignado(app);
  const acompanante = await sesionPasajero(app);

  const cotizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros/cotizacion`, {
    method: 'POST', token: acompanante.token, body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(cotizacion.estado, 200, JSON.stringify(cotizacion.cuerpo));

  const precio = cotizacion.cuerpo.cotizacion;
  assert.equal(precio.origen, 'tarifas');
  assert.equal(precio.reglaReparto, 'partes_iguales');
  assert.equal(precio.detalle.versionParametros, 1);
  assert.ok(precio.detalle.totalEstimado > 0);
  const totalCentavos = Math.round(precio.detalle.totalEstimado * 100);
  assert.equal(precio.importe, Math.round(totalCentavos / precio.cantidadPasajeros) / 100);

  // La misma ruta que usaba el adaptador simulado: 800 + 300 * 1,5 + 50 * 5 = 1500.
  const directa = await app.casosTarifas.estimarViajeCompartido({
    ruta: { distanciaMetros: 1_500, duracionSegundos: 300 },
    cantidadPasajeros: 2,
  });
  assert.equal(directa.origen, 'tarifas');
  assert.equal(directa.importe, 750);
  assert.equal(directa.detalle.totalEstimado, 1500);
  assert.equal(directa.detalle.versionParametros, 1);

  const incorporacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST',
    token: acompanante.token,
    body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));
  assert.equal(incorporacion.cuerpo.pasajero.precio.origen, 'tarifas');
  assert.equal(incorporacion.cuerpo.pasajero.precio.reglaReparto, 'partes_iguales');
  assert.ok(incorporacion.cuerpo.pasajero.precio.importe > 0);

  // El corte 3a agrega órdenes y capturas simuladas al dominio de M7. Todavía no hay rutas
  // HTTP para ellas: el contrato y los endpoints son del corte 3b. Los medios de pago y las
  // órdenes conviven en el mismo servicio sin exponer tokens ni operaciones internas.
  assert.equal(typeof app.casosTarifas.registrarTarifaFinal, 'function');
  assert.equal(typeof app.casosTarifas.pagarOrden, 'function');
  assert.equal(typeof app.casosTarifas.obtenerOrden, 'function');
  assert.equal(typeof app.casosTarifas.listarPagosDeUsuario, 'function');
  assert.equal(typeof app.casosTarifas.listarOrdenesDeViaje, 'function');
  assert.equal(app.casosTarifas.crearOrdenPago, undefined);
  assert.equal(app.casosTarifas.registrarPago, undefined);
});

test('M7: la cotización pública existe en el dominio y la ruta exige sesión',
  async (t) => {
    const app = await crearAppDePrueba({ MAPAS_ADAPTADOR: 'falso' });
    t.after(() => app.cerrar());

    const cotizacion = await app.casosTarifas.calcularCotizacion({
      usuarioId: randomUUID(),
      datos: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
    });
    assert.equal(cotizacion.cotizacion.importe, 1500);
    assert.equal(cotizacion.cotizacion.moneda, 'ARS');

    const ruta = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
      method: 'POST',
      body: { origen: ORIGEN, destino: DESTINO },
    });
    assert.equal(ruta.estado, 401, JSON.stringify(ruta.cuerpo));
    assert.equal(ruta.cuerpo.error.codigo, 'TOKEN_REQUERIDO');
  });

test('M6: al finalizar, M7 registra y captura la tarifa final del pagador', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  const metodo = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
    method: 'POST', token: cliente.token, body: { token: 'tok_visa_4242' },
  });
  assert.equal(metodo.estado, 201, JSON.stringify(metodo.cuerpo));

  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
  assert.equal(finalizacion.cuerpo.viaje.estado, 'finalizado');
  // El contrato de M6 no cambia: la orden vive en M7 y no se agrega al viaje.
  assert.equal(finalizacion.cuerpo.viaje.ordenes, undefined);

  const { ordenes } = await app.casosTarifas.listarOrdenesDeViaje({
    actor: cliente.usuario,
    viajeId: viaje.id,
  });
  assert.equal(ordenes.length, 1);
  const [orden] = ordenes;
  // 800 + 300 * 2,45 km + 50 * 10 min = 2.035,00.
  assert.equal(orden.importe, 2_035);
  assert.equal(orden.estado, 'capturada');
  assert.equal(orden.usuarioId, cliente.usuario.id);
  assert.equal(orden.conductorUsuarioId, conductor.usuario.id);
  assert.equal(orden.metodoPagoId, metodo.cuerpo.metodo.id);
  // Comisión del 20 %: 407,00; neto 1.628,00.
  assert.equal(orden.comision, 407);
  assert.equal(orden.neto, 1_628);
  assert.equal(orden.token, undefined);
});

test('M6: un viaje compartido deja una orden capturada por pagador', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  const acompanante = await sesionPasajero(app);
  for (const sesion of [cliente, acompanante]) {
    const metodo = await peticion(app.baseUrl, '/tarifas/me/metodos-pago', {
      method: 'POST', token: sesion.token, body: { token: 'tok_visa_4242' },
    });
    assert.equal(metodo.estado, 201, JSON.stringify(metodo.cuerpo));
  }

  const incorporacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/pasajeros`, {
    method: 'POST', token: acompanante.token, body: { origen: ORIGEN, destino: DESTINO },
  });
  assert.equal(incorporacion.estado, 201, JSON.stringify(incorporacion.cuerpo));

  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_455, duracionSegundos: 600 },
  });
  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));

  const { ordenes } = await app.casosTarifas.listarOrdenesDeViaje({
    actor: conductor.usuario,
    viajeId: viaje.id,
  });
  assert.equal(ordenes.length, 2);
  assert.deepEqual(
    ordenes.map((orden) => orden.usuarioId).sort(),
    [cliente.usuario.id, acompanante.usuario.id].sort(),
  );
  assert.ok(ordenes.every((orden) => orden.estado === 'capturada'));
  const totalCentavos = ordenes.reduce(
    (total, orden) => total + Math.round(orden.importe * 100),
    0,
  );
  // 800 + 300 * 2,455 km + 50 * 10 min = 2.036,50.
  assert.equal(totalCentavos, 203_650);
  assert.deepEqual(
    ordenes.map((orden) => Math.round(orden.importe * 100)).sort((a, b) => a - b),
    [101_825, 101_825],
  );
});

test('M6: la cancelación se completa si M7 no puede registrar el cargo', async (t) => {
  // M7 caído en el registro del cargo: la cancelación no puede fallar por eso. El viaje queda
  // cancelado y el snapshot señala el origen para conciliar (reintentar el cargo o pagarlo).
  const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '0' }, {
    servicioTarifas: {
      async calcularCargoCancelacion() {
        throw new Error('M7 caído');
      },
      async registrarCargoCancelacion() {
        throw new Error('M7 caído');
      },
      async estimarViajeCompartido() {
        throw new Error('M7 caído');
      },
      async registrarTarifaFinal() {
        throw new Error('M7 caído');
      },
    },
  });
  t.after(() => app.cerrar());

  const { cliente, viaje } = await viajeAsignado(app);
  const cancelacion = await peticion(app.baseUrl,
    `/viajes/${viaje.id}/cancelacion-cliente`, {
      method: 'POST', token: cliente.token, body: { motivo: 'Cancelo sin M7' },
    });

  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));
  assert.equal(cancelacion.cuerpo.viaje.estado, 'cancelado');
  assert.deepEqual(cancelacion.cuerpo.viaje.cargoCancelacion, {
    aplica: true,
    motivo: 'No hay ventana de gracia configurada.',
    importe: null,
    moneda: null,
    origen: 'no-disponible',
    ordenId: null,
    estado: null,
  });
  assert.deepEqual(await app.repositorios.ordenes.listarPorViaje({ viajeId: viaje.id }), []);
});

test('M6: la finalización no falla si M7 o la pasarela no están disponibles', async (t) => {
  const app = await crearAppDePrueba({}, {
    servicioTarifas: {
      async calcularCargoCancelacion() {
        throw new Error('M7 caído');
      },
      async estimarViajeCompartido() {
        throw new Error('M7 caído');
      },
      async registrarTarifaFinal() {
        throw new Error('M7 caído');
      },
    },
  });
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await iniciarViaje(app, { cliente, conductor, viaje });
  const finalizacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });

  assert.equal(finalizacion.estado, 200, JSON.stringify(finalizacion.cuerpo));
  assert.equal(finalizacion.cuerpo.viaje.estado, 'finalizado');
  assert.equal(finalizacion.cuerpo.viaje.finalizadoEn !== null, true);
  const ordenes = await app.repositorios.ordenes.listarPorViaje({ viajeId: viaje.id });
  assert.deepEqual(ordenes, []);
});
