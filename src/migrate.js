import { cargarEntorno } from './config/entorno.js';
import { crearPool } from './infra/db/pool.js';
import { aplicarMigraciones } from './infra/db/migraciones.js';

let entorno;
try {
  entorno = cargarEntorno();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (entorno.PERSISTENCIA !== 'postgres') {
  console.error('npm run migrate requiere PERSISTENCIA=postgres.');
  process.exit(1);
}

const pool = crearPool(entorno);

try {
  const resultado = await aplicarMigraciones(pool);
  console.info(`Migraciones aplicadas: ${resultado.aplicadas} de ${resultado.total}.`);
} catch (error) {
  console.error(`Error durante las migraciones: ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
