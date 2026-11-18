import pg from 'pg';
import { logger } from '../observabilidad/logger.js';

const { Pool } = pg;

export function crearPool(entorno) {
  const pool = new Pool({
    connectionString: entorno.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', (error) => {
    logger.error('error en el pool de PostgreSQL', { error: error.message });
  });

  return pool;
}
