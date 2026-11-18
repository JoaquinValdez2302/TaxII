import test from 'node:test';
import assert from 'node:assert/strict';
import { context, trace, TraceFlags } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { almacenContexto } from '../../src/infra/observabilidad/contexto.js';
import { logger } from '../../src/infra/observabilidad/logger.js';

test('el log JSON incluye requestId y contexto de traza, y redacta secretos', () => {
  process.env.LOG_LEVEL = 'info';
  const lineas = [];
  const original = console.info;
  console.info = (linea) => lineas.push(linea);

  const manager = new AsyncLocalStorageContextManager();
  context.setGlobalContextManager(manager);

  const span = trace.wrapSpanContext({
    traceId: '0123456789abcdef0123456789abcdef',
    spanId: '0123456789abcdef',
    traceFlags: TraceFlags.SAMPLED,
  });

  try {
    almacenContexto.run({ requestId: 'req-123' }, () => {
      context.with(trace.setSpan(context.active(), span), () => {
        logger.info('evento de prueba', {
          authorization: 'Bearer secreto',
          token: 'glc_abcdefghijklmnop',
          detalle: 'visible',
        });
      });
    });
  } finally {
    console.info = original;
    context.disable();
    manager.disable();
  }

  assert.equal(lineas.length, 1);
  const entrada = JSON.parse(lineas[0]);
  assert.equal(entrada.requestId, 'req-123');
  assert.equal(entrada.trace_id, '0123456789abcdef0123456789abcdef');
  assert.equal(entrada.span_id, '0123456789abcdef');
  assert.equal(entrada.authorization, '[REDACTADO]');
  assert.equal(entrada.token, '[REDACTADO]');
  assert.equal(entrada.detalle, 'visible');
  assert.ok(!lineas[0].includes('glc_'));
});
