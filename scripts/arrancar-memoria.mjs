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
 */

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

// Sólo se completan las variables ausentes: un `.env` existente o el entorno del shell manda.
const predeterminados = {
  NODE_ENV: 'development',
  PERSISTENCIA: 'memoria',
  SEMILLA_AL_ARRANCAR: 'true',
  JWT_SECRET: 'desarrollo-cambiar-por-un-secreto-de-al-menos-32-caracteres',
  CORS_ORIGENES: 'http://localhost:3000',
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

console.info('Modo en memoria: sin Docker, sin PostgreSQL y sin migraciones.');
if (fijados.length > 0) {
  console.info(`Variables completadas por el lanzador: ${fijados.join(', ')}.`);
}
console.info('Los datos se pierden al cerrar el proceso.\n');

await import('../src/infra/observabilidad/otel-registro.mjs');
await import('../src/servidor.js');
