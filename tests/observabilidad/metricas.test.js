import test from 'node:test';
import assert from 'node:assert/strict';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  registrarBusqueda,
  registrarBusquedaCercanos,
  registrarCancelacion,
  registrarCargoCancelacion,
  registrarIdempotencia,
  registrarJob,
  registrarLagUbicacion,
  registrarLogin,
  registrarOferta,
  registrarMetricasProceso,
  registrarRateLimit,
  registrarSseConexion,
  registrarSseEvento,
  registrarTiempoAsignacion,
  registrarTransicion,
} from '../../src/infra/observabilidad/metricas.js';

test('las métricas de negocio se registran con baja cardinalidad', async () => {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({
    exporter,
    exportIntervalMillis: 60_000,
  });
  const provider = new MeterProvider({ readers: [reader] });
  metrics.setGlobalMeterProvider(provider);
  registrarMetricasProceso();

  try {
    registrarOferta('emitida', 2);
    registrarBusqueda('creada', 1);
    registrarTiempoAsignacion(12.5);
    registrarTransicion({ operacion: 'iniciarViaje', hacia: 'en_curso' });
    registrarCancelacion({ origen: 'cliente', conCargo: true, tarifasSimuladas: true });
    registrarCargoCancelacion({ importe: 500, moneda: 'ARS', simulado: true });
    registrarLagUbicacion(1.5);
    registrarBusquedaCercanos('encontrados');
    registrarIdempotencia('ejecutada');
    registrarLogin('exitoso');
    registrarRateLimit('/auth/login');
    registrarSseConexion(1);
    registrarSseEvento('estado');
    registrarJob({ nombre: 'despacho.vencimientos', duracionSegundos: 0.2, resultado: 'ok' });

    await provider.forceFlush();

    const metricas = exporter.getMetrics()
      .flatMap((resource) => resource.scopeMetrics)
      .flatMap((scope) => scope.metrics);
    const nombres = metricas.map((metrica) => metrica.descriptor.name);

    for (const nombre of [
      'taxii.dispatch.offers',
      'taxii.dispatch.searches',
      'taxii.dispatch.time_to_assignment',
      'taxii.trips.transitions',
      'taxii.trips.cancellations',
      'taxii.trips.cancellation_charge',
      'taxii.location.update_lag',
      'taxii.location.nearby_searches',
      'taxii.idempotency.executions',
      'taxii.auth.login_attempts',
      'taxii.auth.rate_limited',
      'taxii.sse.connections',
      'taxii.sse.events',
      'taxii.jobs.runs',
      'taxii.jobs.duration',
      'taxii.process.cpu',
    ]) {
      assert.ok(nombres.includes(nombre), `falta la métrica ${nombre}`);
      const metrica = metricas.find((item) => item.descriptor.name === nombre);
      assert.ok(metrica.dataPoints.length > 0, `sin puntos la métrica ${nombre}`);
    }

    const cpu = metricas.find((item) => item.descriptor.name === 'taxii.process.cpu');
    assert.ok(cpu.dataPoints[0].value >= 0);
  } finally {
    await provider.shutdown();
    metrics.disable();
  }
});
