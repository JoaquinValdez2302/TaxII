import pg from 'pg';

const { Pool } = pg;

export function crearPool(entorno) {
  return new Pool({
    connectionString: entorno.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}
