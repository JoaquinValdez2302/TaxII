import { z } from 'zod';

const booleanTexto = z
  .enum(['true', 'false'])
  .optional()
  .transform((valor) => valor === 'true');

const esquemaOtel = z
  .object({
    OTEL_HABILITADO: booleanTexto,
    OTEL_SDK_DISABLED: booleanTexto,
    OTEL_SERVICE_NAME: z.string().trim().min(1).default('taxii'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().trim().optional(),
    OTEL_EXPORTER_OTLP_PROTOCOL: z
      .enum(['http/protobuf', 'http/json', 'grpc'])
      .default('http/protobuf'),
    OTEL_EXPORTER_OTLP_HEADERS: z.string().trim().optional(),
    OTEL_EXPORTER_OTLP_COMPRESSION: z.enum(['gzip', 'none']).default('gzip'),
    OTEL_EXPORTER_OTLP_TIMEOUT: z.coerce.number().int().positive().default(10_000),
    OTEL_TRACES_EXPORTER: z.enum(['otlp', 'console', 'none']).default('otlp'),
    OTEL_METRICS_EXPORTER: z.enum(['otlp', 'console', 'none']).default('otlp'),
    OTEL_LOGS_EXPORTER: z.enum(['otlp', 'console', 'none']).default('otlp'),
    OTEL_TRACES_SAMPLER: z
      .enum([
        'always_on',
        'always_off',
        'traceidratio',
        'parentbased_always_on',
        'parentbased_always_off',
        'parentbased_traceidratio',
      ])
      .default('parentbased_traceidratio'),
    OTEL_TRACES_SAMPLER_ARG: z.coerce.number().min(0).max(1).default(0.1),
    OTEL_METRIC_EXPORT_INTERVAL: z.coerce.number().int().positive().default(60_000),
    OTEL_LOG_LEVEL: z
      .enum(['none', 'error', 'warn', 'info', 'debug', 'verbose', 'all'])
      .default('error'),
  })
  .superRefine((valor, ctx) => {
    const activa = valor.OTEL_HABILITADO && !valor.OTEL_SDK_DISABLED;
    if (!activa) {
      return;
    }

    if (!valor.OTEL_EXPORTER_OTLP_ENDPOINT) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message: 'es obligatorio cuando OTEL_HABILITADO=true',
      });
      return;
    }

    let endpoint;
    try {
      endpoint = new URL(valor.OTEL_EXPORTER_OTLP_ENDPOINT);
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message: 'debe ser una URL válida',
      });
      return;
    }

    if (!['http:', 'https:'].includes(endpoint.protocol)) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message: 'debe usar http o https',
      });
      return;
    }

    if (endpoint.protocol === 'http:' && !esHostLocal(endpoint.hostname)) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message: 'debe usar https salvo que apunte a localhost',
      });
    }

    if (!esHostLocal(endpoint.hostname) && !valor.OTEL_EXPORTER_OTLP_HEADERS) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_HEADERS'],
        message: 'es obligatorio para un endpoint remoto',
      });
    }
  })
  .transform((valor) => {
    const endpoint = valor.OTEL_EXPORTER_OTLP_ENDPOINT?.replace(/\/$/, '') || undefined;
    return {
      ...valor,
      OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
      OTEL_EXPORTER_OTLP_HEADERS: valor.OTEL_EXPORTER_OTLP_HEADERS || undefined,
      telemetriaActiva: valor.OTEL_HABILITADO && !valor.OTEL_SDK_DISABLED,
    };
  });

function esHostLocal(hostname) {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function cargarArchivoEnv() {
  try {
    process.loadEnvFile('.env');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

export function cargarEntornoOtel() {
  cargarArchivoEnv();
  const entorno = validarEntornoOtel(process.env);

  if (entorno.telemetriaActiva) {
    // El SDK lee estas variables directamente. Se completan defaults seguros sin
    // pisar valores explícitos del entorno.
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = entorno.OTEL_EXPORTER_OTLP_ENDPOINT;
    process.env.OTEL_TRACES_SAMPLER = entorno.OTEL_TRACES_SAMPLER;
    process.env.OTEL_TRACES_SAMPLER_ARG ??= String(entorno.OTEL_TRACES_SAMPLER_ARG);
    process.env.OTEL_METRIC_EXPORT_INTERVAL ??= String(entorno.OTEL_METRIC_EXPORT_INTERVAL);
    process.env.OTEL_EXPORTER_OTLP_COMPRESSION ??= entorno.OTEL_EXPORTER_OTLP_COMPRESSION;
    process.env.OTEL_EXPORTER_OTLP_TIMEOUT ??= String(entorno.OTEL_EXPORTER_OTLP_TIMEOUT);
    process.env.OTEL_LOG_LEVEL ??= entorno.OTEL_LOG_LEVEL;
  }

  return Object.freeze(entorno);
}

export function validarEntornoOtel(fuente) {
  const resultado = esquemaOtel.safeParse(fuente);

  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((issue) => {
        const campo = issue.path.join('.') || '(entorno)';
        const mensaje = campo === 'OTEL_EXPORTER_OTLP_HEADERS'
          ? 'valor inválido'
          : issue.message;
        return `${campo}: ${mensaje}`;
      })
      .join('; ');
    throw new Error(`Configuración OTel inválida: ${detalle}`);
  }

  return resultado.data;
}
