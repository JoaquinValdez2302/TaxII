import { readFileSync } from 'node:fs';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import {
  ExpressInstrumentation,
  ExpressLayerType,
} from '@opentelemetry/instrumentation-express';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import {
  marcarTelemetriaHabilitada,
  registrarApagadoTelemetria,
} from './cicloTelemetria.js';
import { registrarMetricasProceso } from './metricas.js';

const PARAMETROS_QUERY_SENSIBLES = [
  'token',
  'access_token',
  'refresh_token',
  'authorization',
  'password',
  'contrasena',
  'codigo',
  'codigoVerificacion',
  'email',
  'direccion',
  'latitud',
  'longitud',
  'origenLatitud',
  'origenLongitud',
  'destinoLatitud',
  'destinoLongitud',
];

let sdk = null;

function leerVersion() {
  try {
    const paquete = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    );
    return paquete.version;
  } catch {
    return 'desconocida';
  }
}

function rutaIgnorada(url) {
  let ruta = String(url ?? '').split('?')[0];
  try {
    ruta = new URL(url, 'http://localhost').pathname;
  } catch {
    // Se usa el recorte manual de arriba.
  }

  return /^\/(health|ready)\/?$/.test(ruta) || /^\/viajes\/[^/]+\/eventos\/?$/.test(ruta);
}

function crearIgnorarSalidaOtlp(endpoint) {
  let host;
  let rutaBase;
  try {
    const url = new URL(endpoint);
    host = url.hostname.toLowerCase();
    rutaBase = url.pathname.replace(/\/$/, '');
  } catch {
    return () => false;
  }

  return (opciones) => {
    const destino = String(opciones?.hostname ?? opciones?.host ?? '')
      .split(':')[0]
      .toLowerCase();
    const ruta = String(opciones?.path ?? '');
    const prefijo = `${rutaBase}/v1/`;
    return destino === host && (ruta.startsWith(prefijo) || ruta.startsWith('/v1/'));
  };
}

export async function iniciarTelemetria(config) {
  if (!config?.telemetriaActiva || sdk) {
    return false;
  }

  const instrumentaciones = [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (request) => rutaIgnorada(request.url),
      ignoreOutgoingRequestHook: crearIgnorarSalidaOtlp(config.OTEL_EXPORTER_OTLP_ENDPOINT),
      redactedQueryParams: PARAMETROS_QUERY_SENSIBLES,
      redactedQueryParamsServer: PARAMETROS_QUERY_SENSIBLES,
      applyCustomAttributesOnSpan: (span) => {
        span.setAttribute('url.query', '[REDACTADO]');
        span.setAttribute('url.full', '[REDACTADO]');
      },
    }),
    new ExpressInstrumentation({
      ignoreLayersType: [ExpressLayerType.MIDDLEWARE],
    }),
    new PgInstrumentation({
      enhancedDatabaseReporting: false,
      ignoreConnectSpans: true,
      enableTraceContextPropagation: false,
    }),
    new RuntimeNodeInstrumentation(),
  ];

  const nuevoSdk = new NodeSDK({
    serviceName: config.OTEL_SERVICE_NAME,
    resource: resourceFromAttributes({
      [ATTR_SERVICE_VERSION]: leerVersion(),
      'deployment.environment': process.env.NODE_ENV ?? 'development',
    }),
    instrumentations: instrumentaciones,
  });

  nuevoSdk.start();
  registrarMetricasProceso();
  sdk = nuevoSdk;
  marcarTelemetriaHabilitada(true);
  registrarApagadoTelemetria(async () => {
    const actual = sdk;
    sdk = null;
    marcarTelemetriaHabilitada(false);
    if (actual) {
      await actual.shutdown();
    }
  });

  return true;
}
