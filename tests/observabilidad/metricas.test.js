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
  registrarCancelacion,
  registrarCargoCancelacion,
  registrarJob,
  registrarOferta,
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

  try {
    registrarOferta('emitida', 2);
    registrarTiempoAsignacion(12.5);
    registrarTransicion({ operacion: 'iniciarViaje', hacia: 'en_curso' });
    registrarCancelacion({ origen: 'cliente', conCargo: true, tarifasSimuladas: true });
    registrarCargoCancelacion({ importe: 500, moneda: 'ARS', simulado: true });
    registrarJob({ nombre: 'despacho.vencimientos', duracionSegundos: 0.2, resultado: 'ok' });

    await provider.forceFlush();

    const nombres = exporter.getMetrics()
      .flatMap((resource) => resource.scopeMetrics)
      .flatMap((scope) => scope.metrics)
      .map((metrica) => metrica.descriptor.name);

    for (const nombre of [
      'taxii.dispatch.offers',
      'taxii.dispatch.time_to_assignment',
      'taxii.trips.transitions',
      'taxii.trips.cancellations',
      'taxii.trips.cancellation_charge',
      'taxii.jobs.runs',
      'taxii.jobs.duration',
    ]) {
      assert.ok(nombres.includes(nombre), `falta la métrica ${nombre}`);
    }
  } finally {
    await provider.shutdown();
    metrics.disable();
  }
});
