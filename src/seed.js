import { cargarEntorno } from './config/entorno.js';
import { crearPool } from './infra/db/pool.js';
import { sembrarUsuarios } from './infra/db/semilla.js';
import { crearHasherBcrypt } from './infra/seguridad/hasherBcrypt.js';
import { detallarError } from './infra/observabilidad/detallarError.js';

let entorno;
try {
  entorno = cargarEntorno();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (entorno.PERSISTENCIA !== 'postgres') {
  console.error('npm run seed requiere PERSISTENCIA=postgres.');
  process.exit(1);
}

const pool = crearPool(entorno);

try {
  const hasher = crearHasherBcrypt(entorno.BCRYPT_COSTO);
  const sembrados = await sembrarUsuarios(pool, hasher);
  console.info(`Usuarios de prueba sembrados: ${sembrados}.`);
} catch (error) {
  console.error(`Error durante la siembra: ${detallarError(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
