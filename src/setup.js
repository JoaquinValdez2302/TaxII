import { cargarEntorno } from './config/entorno.js';
import { crearPool } from './infra/db/pool.js';
import { aplicarMigraciones } from './infra/db/migraciones.js';
import { sembrarUsuarios } from './infra/db/semilla.js';
import { sembrarDatosDePrueba } from './infra/semilla/datosDePrueba.js';
import { crearAplicacion } from './composicion.js';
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
  console.error('npm run setup requiere PERSISTENCIA=postgres.');
  process.exit(1);
}

const pool = crearPool(entorno);
let aplicacion = null;

try {
  const resultado = await aplicarMigraciones(pool);
  console.info(`Migraciones aplicadas: ${resultado.aplicadas} de ${resultado.total}.`);

  const hasher = crearHasherBcrypt(entorno.BCRYPT_COSTO);
  const sembrados = await sembrarUsuarios(pool, hasher);
  console.info(`Usuarios de prueba sembrados: ${sembrados}.`);

  /**
   * Los perfiles se siembran a través de los casos de uso, así que hace falta la aplicación
   * armada. Se construye con el pool ya abierto y se cierra enseguida: este proceso no
   * escucha, y las tareas periódicas que `crearAplicacion` arranca las detiene `cerrar()`.
   *
   * La siembra de datos no se saltea cuando los usuarios ya existían: es idempotente y
   * refresca la posición de los choferes, que caduca por TTL.
   *
   * Con `NODE_ENV=test` no se siembra. La suite de integración contra PostgreSQL corre sobre
   * esta misma base, y cada caso da por sentado que los únicos conductores disponibles en el
   * radio son los que crea él. Dos choferes sembrados en el centro alcanzan para desplazar al
   * conductor del caso fuera de la ronda de ofertas —acotada por
   * `DESPACHO_OFERTAS_SIMULTANEAS`— y entonces nunca recibe la oferta que el caso espera.
   */
  if (entorno.NODE_ENV === 'test') {
    console.info('Datos de prueba: no se siembran con NODE_ENV=test.');
  } else {
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool, hasher } });
    const datos = await sembrarDatosDePrueba({
      casosConductores: aplicacion.casosConductores,
      casosClientes: aplicacion.casosClientes,
      casosTarifas: aplicacion.casosTarifas,
      casosUbicacion: aplicacion.casosUbicacion,
      repositorioUsuarios: aplicacion.repositorios.usuarios,
      reloj: { ahora: () => new Date() },
      registrar: (mensaje) => console.warn(mensaje),
    });
    console.info(
      `Datos de prueba: ${datos.choferes} choferes listos para operar, `
      + `${datos.pasajeros} pasajeros con método de pago`
      + (datos.omitidos > 0 ? `, ${datos.omitidos} omitidos` : '')
      + '.',
    );
  }
} catch (error) {
  console.error(`Error durante la preparación: ${detallarError(error)}`);
  process.exitCode = 1;
} finally {
  // `cerrar()` detiene las tareas periódicas, pero no cierra un pool que recibió inyectado:
  // el dueño del pool es quien lo creó. Si no se cierra a mano, este proceso no termina.
  if (aplicacion) {
    await aplicacion.cerrar();
  }
  await pool.end();
}
