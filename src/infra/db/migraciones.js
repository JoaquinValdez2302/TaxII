import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIRECTORIO_MIGRACIONES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'migraciones',
);

export async function aplicarMigraciones(pool, { registrar = console.info } = {}) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.migraciones (
      nombre text PRIMARY KEY,
      aplicada_en timestamptz NOT NULL DEFAULT now()
    )
  `);

  const archivos = (await readdir(DIRECTORIO_MIGRACIONES))
    .filter((archivo) => archivo.endsWith('.sql'))
    .sort();

  const { rows } = await pool.query('SELECT nombre FROM public.migraciones');
  const aplicadas = new Set(rows.map((fila) => fila.nombre));
  let cantidad = 0;

  for (const archivo of archivos) {
    if (aplicadas.has(archivo)) {
      continue;
    }

    const sql = await readFile(path.join(DIRECTORIO_MIGRACIONES, archivo), 'utf8');
    const cliente = await pool.connect();

    try {
      await cliente.query('BEGIN');
      await cliente.query(sql);
      await cliente.query('INSERT INTO public.migraciones (nombre) VALUES ($1)', [archivo]);
      await cliente.query('COMMIT');
      cantidad += 1;
      registrar(`Migración aplicada: ${archivo}`);
    } catch (error) {
      await cliente.query('ROLLBACK');
      throw error;
    } finally {
      cliente.release();
    }
  }

  return { aplicadas: cantidad, total: archivos.length };
}
