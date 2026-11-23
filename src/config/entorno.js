import { z } from 'zod';

// El `.optional()` va antes del `transform` a propósito, y no hay `.default()`: en Zod 4
// `.default(x)` entrega `x` tal cual cuando la variable falta, sin pasarlo por el `enum` ni
// por el `transform`. Con `.default('false')` el valor ausente quedaba siendo el string
// 'false', que es truthy, así que todo `if (entorno.LA_BANDERA)` daba verdadero: la siembra
// de usuarios corría siempre y `trust proxy` quedaba activo sin pedirlo. Si alguna vez hace
// falta un valor por omisión explícito, usar `.prefault()`, que sí lo valida.
const booleanTexto = z
  .enum(['true', 'false'])
  .optional()
  .transform((valor) => valor === 'true');

const esquemaEntorno = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    PERSISTENCIA: z.enum(['postgres', 'memoria']).default('postgres'),
    DATABASE_URL: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
    JWT_EMISOR: z.string().min(1).default('taxii'),
    JWT_AUDIENCIA: z.string().min(1).default('taxii-api'),
    JWT_TTL_ACCESO_SEGUNDOS: z.coerce.number().int().positive().default(900),
    JWT_TTL_REFRESCO_SEGUNDOS: z.coerce.number().int().positive().default(2_592_000),
    BCRYPT_COSTO: z.coerce.number().int().min(4).max(15).default(12),
    CORS_ORIGENES: z.string().default(''),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(5),
    RATE_LIMIT_LOGIN_VENTANA_MS: z.coerce.number().int().positive().default(60_000),
    RECUPERACION_TTL_MS: z.coerce.number().int().positive().default(1_800_000),
    IDEMPOTENCIA_TTL_MS: z.coerce.number().int().positive().default(86_400_000),
    UBICACION_TTL_MS: z.coerce.number().int().positive().default(30_000),
    UBICACION_RADIO_BUSQUEDA_M: z.coerce.number().positive().default(3_000),
    UBICACION_RETENCION_DIAS: z.coerce.number().int().positive().default(7),
    UBICACION_INGESTA: z.enum(['ingenua', 'lotes']).default('ingenua'),
    UBICACION_LOTE_MAXIMO: z.coerce.number().int().min(1).max(1000).default(200),
    UBICACION_LOTE_ESPERA_MS: z.coerce.number().int().min(1).max(5000).default(100),
    GEOHASH_PRECISION: z.coerce.number().int().min(3).max(8).default(6),
    CACHE_ADAPTADOR: z.enum(['memoria', 'redis']).default('memoria'),
    REDIS_URL: z.string().min(1).optional(),
    REDIS_PING_TIMEOUT_MS: z.coerce.number().int().positive().default(1_000),
    MENSAJERIA_ADAPTADOR: z.enum(['memoria', 'rabbitmq']).default('memoria'),
    RABBITMQ_URL: z.string().min(1).optional(),
    RABBITMQ_EXCHANGE: z.string().min(1).default('taxii.eventos'),
    RABBITMQ_QUEUE: z.string().min(1).default('taxii.m8.notificaciones'),
    RABBITMQ_PREFETCH: z.coerce.number().int().min(1).max(200).default(10),
    RABBITMQ_RECONEXION_MS: z.coerce.number().int().positive().default(2_000),
    OUTBOX_INTERVALO_MS: z.coerce.number().int().positive().default(1_000),
    OUTBOX_LOTE: z.coerce.number().int().min(1).max(1_000).default(100),
    OUTBOX_REINTENTOS_MAXIMOS: z.coerce.number().int().min(1).max(100).default(10),
    NOTIFICACIONES_REINTENTOS_MAXIMOS: z.coerce.number().int().min(1).max(20).default(3),
    NOTIFICACIONES_REINTENTO_BASE_MS: z.coerce.number().int().positive().default(2_000),
    VIAJES_QR_TTL_MS: z.coerce.number().int().positive().default(300_000),
    ETA_VELOCIDAD_PROMEDIO_KMH: z.coerce.number().positive().default(25),
    MAPAS_ADAPTADOR: z.enum(['haversine', 'falso']).default('haversine'),
    DESPACHO_OFERTA_TTL_MS: z.coerce.number().int().positive().default(30_000),
    DESPACHO_BUSQUEDA_MS: z.coerce.number().int().positive().default(180_000),
    DESPACHO_OFERTAS_SIMULTANEAS: z.coerce.number().int().min(1).max(50).default(3),
    DESPACHO_RADIO_BUSQUEDA_M: z.coerce.number().positive().optional(),
    DESPACHO_VENCIMIENTOS_INTERVALO_MS: z.coerce.number().int().positive().default(5_000),
    VIAJES_GRACIA_CANCELACION_MS: z.coerce.number().int().nonnegative().default(120_000),
    VIAJES_INTENTOS_CODIGO_MAXIMOS: z.coerce.number().int().min(1).max(20).default(5),
    VIAJES_COMPARTIDO_DESVIO_MAXIMO_M: z.coerce.number().positive().default(2_000),
    VIAJES_COMPARTIDO_DEMORA_MAXIMA_S: z.coerce.number().positive().default(600),
    TARIFAS_COTIZACION_TTL_MS: z.coerce.number().int().positive().default(600_000),
    TARIFAS_CARGO_CANCELACION_BASE: z.coerce.number().nonnegative().default(500),
    TARIFAS_CARGO_CANCELACION_POR_KM: z.coerce.number().nonnegative().default(50),
    TARIFAS_CARGO_CANCELACION_MAXIMO: z.coerce.number().positive().default(3_000),
    TARIFAS_VIAJE_BASE: z.coerce.number().nonnegative().default(800),
    TARIFAS_VIAJE_POR_KM: z.coerce.number().nonnegative().default(300),
    TARIFAS_VIAJE_POR_MINUTO: z.coerce.number().nonnegative().default(50),
    TARIFAS_MONEDA: z.string().trim().length(3).default('ARS'),
    SEMILLA_AL_ARRANCAR: booleanTexto,
    CONFIAR_EN_PROXY: booleanTexto,
  })
  .superRefine((valor, ctx) => {
    if (valor.PERSISTENCIA === 'postgres' && !valor.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL es obligatoria cuando PERSISTENCIA=postgres',
      });
    }

    if (valor.DESPACHO_OFERTA_TTL_MS > valor.DESPACHO_BUSQUEDA_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['DESPACHO_OFERTA_TTL_MS'],
        message: 'La vigencia de una oferta no puede superar la ventana de búsqueda',
      });
    }

    if (valor.CACHE_ADAPTADOR === 'redis' && !valor.REDIS_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL es obligatoria cuando CACHE_ADAPTADOR=redis',
      });
    }

    if (valor.MENSAJERIA_ADAPTADOR === 'rabbitmq' && !valor.RABBITMQ_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['RABBITMQ_URL'],
        message: 'RABBITMQ_URL es obligatoria cuando MENSAJERIA_ADAPTADOR=rabbitmq',
      });
    }

    if (valor.PERSISTENCIA === 'memoria' && (valor.CACHE_ADAPTADOR === 'redis' || valor.MENSAJERIA_ADAPTADOR === 'rabbitmq')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PERSISTENCIA'],
        message: 'Los adaptadores reales de Redis/RabbitMQ requieren PERSISTENCIA=postgres',
      });
    }

    if (valor.NODE_ENV === 'production' && valor.JWT_SECRET.includes('desarrollo-cambiar')) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET de ejemplo no permitido en producción',
      });
    }

    // Los usuarios de prueba tienen contraseñas publicadas en el README: sembrarlos en
    // producción sería crear cuentas con credenciales conocidas, incluida una de administrador.
    if (valor.NODE_ENV === 'production' && valor.SEMILLA_AL_ARRANCAR) {
      ctx.addIssue({
        code: 'custom',
        path: ['SEMILLA_AL_ARRANCAR'],
        message: 'SEMILLA_AL_ARRANCAR no está permitido en producción',
      });
    }
  })
  .transform((valor) => ({
    ...valor,
    CORS_ORIGENES: valor.CORS_ORIGENES.split(',')
      .map((origen) => origen.trim())
      .filter(Boolean),
  }));

export function cargarEntorno() {
  try {
    process.loadEnvFile('.env');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  return validarEntorno(process.env);
}

export function validarEntorno(fuente) {
  const resultado = esquemaEntorno.safeParse(fuente);

  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((issue) => `${issue.path.join('.') || '(entorno)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida: ${detalle}`);
  }

  return Object.freeze(resultado.data);
}
