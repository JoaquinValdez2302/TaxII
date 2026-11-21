import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-http-';
const CONTRASENA = 'Password123!';
const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };
const PARAMETROS = {
  moneda: 'USD',
  viaje: { base: 10, porKm: 2.5, porMinuto: 0.25 },
  cargoCancelacion: { base: 3, porKm: 0.1, maximo: 40 },
  comisionPct: 15,
};

let pool;
let servidor;
let baseUrl;
let aplicacion;
let disponible = false;
const cotizacionesCreadas = new Set();
const parametrosCreados = new Set();

function mapasFijos() {
  return {
    async estimarRuta() {
      return { distanciaMetros: 1_500, duracionSegundos: 300 };
    },
  };
}

/**
 * Devuelve el esquema `tarifas` a un estado usable: borra las cotizaciones y versiones
 * creadas por esta prueba y reabre la última versión que quede. La semilla no se toca.
 */
async function restaurarTarifas() {
  if (!pool) return;
  if (cotizacionesCreadas.size > 0) {
    await pool.query(
      'DELETE FROM tarifas.cotizaciones WHERE id = ANY($1::uuid[])',
      [[...cotizacionesCreadas]],
    ).catch(() => {});
  }
  if (parametrosCreados.size > 0) {
    await pool.query(
      'DELETE FROM tarifas.parametros WHERE id = ANY($1::uuid[])',
      [[...parametrosCreados]],
    ).catch(() => {});
  }
  await pool.query(
    `UPDATE tarifas.parametros SET vigente_hasta = NULL
      WHERE id = (SELECT id FROM tarifas.parametros ORDER BY version DESC LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM tarifas.parametros WHERE vigente_hasta IS NULL)`,
  ).catch(() => {});
  await pool.query('DELETE FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`])
    .catch(() => {});
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test',
      PERSISTENCIA: 'postgres',
      DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      BCRYPT_COSTO: '4',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    await restaurarTarifas();
    aplicacion = await crearAplicacion({
      entorno,
      dependencias: { pool, servicioMapas: mapasFijos() },
    });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas HTTP de M7 con PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    await restaurarTarifas();
    await pool.end();
  }
});

async function crearUsuario(rol) {
  const email = `${PREFIJO}${rol}-${randomUUID()}@test.local`;
  if (rol === 'pasajero') {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST',
      body: { email, nombre: 'Persona M7', contrasena: CONTRASENA, rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  } else {
    await pool.query(
      `INSERT INTO identidad.usuarios
         (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
       VALUES ($1, $2, 'Persona M7', $3, $4, 'activo', NOW(), NOW())`,
      [randomUUID(), email, rol, await aplicacion.hasher.hashear(CONTRASENA)],
    );
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: CONTRASENA },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso, email };
}

function cotizar(token) {
  return peticion(baseUrl, '/tarifas/cotizaciones', {
    method: 'POST',
    token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1, accesible: false },
  });
}

test('M7 PostgreSQL: parámetros versionados y cotizaciones por HTTP', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const administrador = await crearUsuario('administrador');
  const pasajero = await crearUsuario('pasajero');

  const antes = await peticion(baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(antes.estado, 200, JSON.stringify(antes.cuerpo));
  const versionInicial = antes.cuerpo.parametros.version;

  const primera = await cotizar(pasajero.token);
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
  cotizacionesCreadas.add(primera.cuerpo.cotizacion.id);
  assert.equal(primera.cuerpo.cotizacion.versionParametros, versionInicial);

  const clave = `parametros-${randomUUID()}`;
  const cambio = await peticion(baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT',
    token: administrador.token,
    body: PARAMETROS,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(cambio.estado, 200, JSON.stringify(cambio.cuerpo));
  const nueva = cambio.cuerpo.parametros;
  parametrosCreados.add(nueva.id);
  assert.equal(nueva.version, versionInicial + 1);
  assert.equal(nueva.moneda, 'USD');

  const repetido = await peticion(baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT',
    token: administrador.token,
    body: PARAMETROS,
    headers: { 'idempotency-key': clave },
  });
  assert.equal(repetido.estado, 200);
  assert.equal(repetido.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetido.cuerpo, cambio.cuerpo);

  // La idempotencia no puede dejar dos versiones nuevas creadas por un mismo reintento.
  const { rows: versiones } = await pool.query(
    'SELECT version FROM tarifas.parametros WHERE version > $1 ORDER BY version',
    [versionInicial],
  );
  assert.deepEqual(versiones.map((fila) => fila.version), [versionInicial + 1]);

  // 10 + 2,5 * 1,5 km + 0,25 * 5 min = 15, con la versión nueva persistida.
  const segunda = await cotizar(pasajero.token);
  assert.equal(segunda.estado, 201, JSON.stringify(segunda.cuerpo));
  const cotizacion = segunda.cuerpo.cotizacion;
  cotizacionesCreadas.add(cotizacion.id);
  assert.equal(cotizacion.versionParametros, nueva.version);
  assert.equal(cotizacion.moneda, 'USD');
  assert.equal(cotizacion.importe, 15);

  const { rows } = await pool.query(
    `SELECT usuario_id, parametros_id, importe_centavos
       FROM tarifas.cotizaciones WHERE id = $1`,
    [cotizacion.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].usuario_id, pasajero.usuario.id);
  assert.equal(rows[0].parametros_id, nueva.id);
  assert.equal(rows[0].importe_centavos, 1_500);

  const lectura = await peticion(baseUrl, `/tarifas/cotizaciones/${cotizacion.id}`, {
    token: pasajero.token,
  });
  assert.equal(lectura.estado, 200);
  assert.equal(lectura.cuerpo.cotizacion.expirada, false);
  assert.equal(lectura.cuerpo.cotizacion.importe, 15);
});
