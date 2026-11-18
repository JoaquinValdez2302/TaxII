import test from 'node:test';
import assert from 'node:assert/strict';
import { validarEntornoOtel } from '../../src/config/entornoOtel.js';

const ENDPOINT_REMOTO = 'https://otlp-gateway-prod-us-east-0.grafana.net/otlp';
const HEADERS = 'Authorization=Basic abcdefghijklmnop';

test('la telemetría ausente queda deshabilitada y como booleano', () => {
  const entorno = validarEntornoOtel({});

  assert.equal(entorno.OTEL_HABILITADO, false);
  assert.equal(entorno.telemetriaActiva, false);
  assert.equal(typeof entorno.OTEL_HABILITADO, 'boolean');
  assert.equal(entorno.OTEL_SERVICE_NAME, 'taxii');
});

test('las banderas explícitas se convierten a booleano', () => {
  const encendida = validarEntornoOtel({
    OTEL_HABILITADO: 'true',
    OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT_REMOTO,
    OTEL_EXPORTER_OTLP_HEADERS: HEADERS,
  });
  assert.equal(encendida.telemetriaActiva, true);

  const apagada = validarEntornoOtel({ OTEL_HABILITADO: 'false' });
  assert.equal(apagada.telemetriaActiva, false);

  const deshabilitada = validarEntornoOtel({
    OTEL_HABILITADO: 'true',
    OTEL_SDK_DISABLED: 'true',
    OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT_REMOTO,
    OTEL_EXPORTER_OTLP_HEADERS: HEADERS,
  });
  assert.equal(deshabilitada.telemetriaActiva, false);
});

test('un valor de bandera distinto de true/false se rechaza', () => {
  for (const valor of ['1', 'si', 'TRUE', '']) {
    assert.throws(
      () => validarEntornoOtel({ OTEL_HABILITADO: valor }),
      /Configuración OTel inválida/,
    );
  }
});

test('un endpoint remoto exige https y headers', () => {
  assert.throws(
    () => validarEntornoOtel({
      OTEL_HABILITADO: 'true',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otlp.example.test/otlp',
      OTEL_EXPORTER_OTLP_HEADERS: HEADERS,
    }),
    /https/,
  );

  assert.throws(
    () => validarEntornoOtel({
      OTEL_HABILITADO: 'true',
      OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT_REMOTO,
    }),
    /OTEL_EXPORTER_OTLP_HEADERS/,
  );
});

test('un endpoint local por http no exige autenticación', () => {
  const entorno = validarEntornoOtel({
    OTEL_HABILITADO: 'true',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318/otlp/',
  });

  assert.equal(entorno.telemetriaActiva, true);
  assert.equal(entorno.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://127.0.0.1:4318/otlp');
});

test('los errores no exponen el valor del header de autenticación', () => {
  const secreto = 'Authorization=Basic super-secreto-que-no-debe-salir';
  assert.throws(
    () => validarEntornoOtel({
      OTEL_HABILITADO: 'true',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'no-es-una-url',
      OTEL_EXPORTER_OTLP_HEADERS: secreto,
    }),
    (error) => {
      assert.match(error.message, /OTEL_EXPORTER_OTLP_ENDPOINT/);
      assert.ok(!error.message.includes('super-secreto-que-no-debe-salir'));
      return true;
    },
  );
});
