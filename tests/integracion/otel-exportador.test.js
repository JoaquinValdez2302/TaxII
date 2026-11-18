import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

test('el exportador OTLP envía /v1/traces con autenticación', async () => {
  let resolver;
  const recibida = new Promise((resolve) => {
    resolver = resolve;
  });

  const servidor = createServer((req, res) => {
    const partes = [];
    req.on('data', (parte) => partes.push(parte));
    req.on('end', () => {
      resolver({
        metodo: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        contentType: req.headers['content-type'],
        bytes: Buffer.concat(partes).length,
      });
      res.writeHead(200, { 'content-type': 'application/x-protobuf' });
      res.end();
    });
  });

  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = servidor.address();

  const exporter = new OTLPTraceExporter({
    url: `http://127.0.0.1:${port}/v1/traces`,
    headers: { Authorization: 'Basic credencial-de-prueba' },
    compression: 'none',
    timeoutMillis: 2_000,
  });
  const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });

  try {
    const tracer = provider.getTracer('taxii-test');
    const span = tracer.startSpan('prueba');
    span.end();

    const peticion = await Promise.race([
      recibida,
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('timeout OTLP')), 3_000)),
    ]);

    assert.equal(peticion.metodo, 'POST');
    assert.equal(peticion.url, '/v1/traces');
    assert.equal(peticion.authorization, 'Basic credencial-de-prueba');
    assert.match(peticion.contentType, /application\/x-protobuf/);
    assert.ok(peticion.bytes > 0);
  } finally {
    await provider.shutdown();
    servidor.close();
  }
});
