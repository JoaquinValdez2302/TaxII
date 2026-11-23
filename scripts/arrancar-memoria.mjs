#!/usr/bin/env node
/**
 * Arranca el servidor **sin ninguna tecnología externa**: sin Docker, sin PostgreSQL y sin
 * necesidad de crear un `.env`. Usa los adaptadores en memoria y siembra los usuarios de
 * prueba al iniciar.
 *
 * Uso:
 *   npm run dev:memoria
 *   npm run dev:memoria -- --puerto 4000
 *
 * Es el modo de demostración y de desarrollo rápido. Los datos viven en el proceso: al
 * cerrarlo se pierden. Lo que este modo **no** demuestra es la capa SQL —índices únicos
 * parciales, `SELECT ... FOR UPDATE`, migraciones—, para lo cual hay que levantar PostgreSQL
 * y usar `PERSISTENCIA=postgres`.
 *
 * Funciona en Windows, macOS y Linux porque las variables se fijan en `process.env` antes de
 * importar el servidor, en lugar de depender de la sintaxis del shell.
 *
 * El `.env` se carga **antes** de completar los valores por defecto, para que una
 * configuración local (por ejemplo `CORS_ORIGENES`) nunca sea pisada por el lanzador.
 */

try {
  process.loadEnvFile('.env');
} catch (error) {
  if (error.code !== 'ENOENT') {
    throw error;
  }
}

const argumentos = process.argv.slice(2);
function argumento(nombre) {
  const indice = argumentos.indexOf(`--${nombre}`);
  return indice === -1 ? undefined : argumentos[indice + 1];
}

if (process.env.NODE_ENV === 'production') {
  console.error(
    'Este lanzador es sólo para desarrollo y demostración: fija contraseñas de prueba\n' +
    'conocidas y guarda los datos en memoria. No se ejecuta con NODE_ENV=production.',
  );
  process.exit(1);
}

// Orígenes del cliente local: Vite (5173) y la vista previa del build (4173), por
// hostname. En memoria siempre se permiten para evitar el 403 ORIGEN_NO_PERMITIDO
// cuando el navegador envía `Origin` a través del proxy de Vite.
const ORIGENES_FRONTEND = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function conOrigenesFrontend(valor) {
  const origenes = new Set(
    String(valor ?? '')
      .split(',')
      .map((origen) => origen.trim())
      .filter(Boolean),
  );
  origenes.add('http://localhost:3000');
  for (const origen of ORIGENES_FRONTEND) {
    origenes.add(origen);
  }
  return [...origenes].join(',');
}

// Sólo se completan las variables ausentes: el `.env` y el entorno del shell mandan.
const predeterminados = {
  NODE_ENV: 'development',
  PERSISTENCIA: 'memoria',
  SEMILLA_AL_ARRANCAR: 'true',
  JWT_SECRET: 'desarrollo-cambiar-por-un-secreto-de-al-menos-32-caracteres',
  CORS_ORIGENES: 'http://localhost:3000',
  // Sin tecnologías externas también en la caché y la mensajería: los adaptadores reales
  // exigen PERSISTENCIA=postgres y sus URLs, y este modo evita ambas cosas.
  CACHE_ADAPTADOR: 'memoria',
  MENSAJERIA_ADAPTADOR: 'memoria',
  // El coste de bcrypt baja para que arrancar y sembrar sea inmediato.
  BCRYPT_COSTO: '6',
  // La demo abre una sesión por participante; el límite de producción (5) no alcanza.
  RATE_LIMIT_LOGIN_MAX: '200',
  LOG_LEVEL: 'info',
};

const puerto = argumento('puerto');
if (puerto) {
  process.env.PORT = puerto;
}

const fijados = [];
for (const [clave, valor] of Object.entries(predeterminados)) {
  if (process.env[clave] === undefined) {
    process.env[clave] = valor;
    fijados.push(clave);
  }
}

// En memoria se garantizan los orígenes del frontend local, incluso si el `.env`
// sólo traía el backend. Así el proxy de Vite nunca recibe un 403 por Origin.
process.env.CORS_ORIGENES = conOrigenesFrontend(process.env.CORS_ORIGENES);

// `PERSISTENCIA=postgres` heredado de un `.env` haría fallar el arranque pidiendo DATABASE_URL,
// que es justamente lo que este modo evita. Se avisa y se fuerza memoria.
if (process.env.PERSISTENCIA !== 'memoria') {
  console.warn(
    `Aviso: PERSISTENCIA valía "${process.env.PERSISTENCIA}" y este lanzador usa "memoria".\n` +
    'Para correr contra PostgreSQL usá "npm start" con tu .env.',
  );
  process.env.PERSISTENCIA = 'memoria';
  process.env.SEMILLA_AL_ARRANCAR = 'true';
}

// Un `.env` con adaptadores reales rompería la promesa de "sin tecnologías externas":
// el selector real exige PERSISTENCIA=postgres y una URL. Se avisa y se fuerza memoria.
for (const [selector, url] of [
  ['CACHE_ADAPTADOR', 'REDIS_URL'],
  ['MENSAJERIA_ADAPTADOR', 'RABBITMQ_URL'],
]) {
  if (process.env[selector] === 'memoria') {
    continue;
  }
  console.warn(
    `Aviso: ${selector} valía "${process.env[selector]}" y este lanzador usa "memoria".`,
  );
  process.env[selector] = 'memoria';
  delete process.env[url];
}

console.info('Modo en memoria: sin Docker, sin PostgreSQL y sin migraciones.');
console.info(`CORS permitidos: ${process.env.CORS_ORIGENES}.`);
if (fijados.length > 0) {
  console.info(`Variables completadas por el lanzador: ${fijados.join(', ')}.`);
}
console.info('Los datos se pierden al cerrar el proceso.\n');

await import('../src/infra/observabilidad/otel-registro.mjs');
await import('../src/servidor.js');
