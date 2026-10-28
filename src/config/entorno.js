import { z } from 'zod';

const booleanTexto = z
  .enum(['true', 'false'])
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
    CONFIAR_EN_PROXY: booleanTexto.default('false'),
  })
  .superRefine((valor, ctx) => {
    if (valor.PERSISTENCIA === 'postgres' && !valor.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL es obligatoria cuando PERSISTENCIA=postgres',
      });
    }

    if (valor.NODE_ENV === 'production' && valor.JWT_SECRET.includes('desarrollo-cambiar')) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET de ejemplo no permitido en producción',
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
