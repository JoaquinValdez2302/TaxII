import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import { viajeAsignado, sesionPasajero } from '../ayudas/viajes.js';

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

    // Se mantienen los importes históricos: 500 de base y 50 por kilómetro.
    assert.ok(cargo.importe >= 500);
    assert.ok(cargo.importe < 3_000);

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

  // M7 todavía no expone cobros: no hay orden, cobro, liquidación ni reintegro entre los
  // casos de uso. Los métodos de pago simulados (RF-7.2) sí existen desde el corte 2.
  const metodos = Object.keys(app.casosTarifas);
  assert.ok(metodos.every((metodo) => !/orden|cobro|liquidacion|reintegro/i.test(metodo)));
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
