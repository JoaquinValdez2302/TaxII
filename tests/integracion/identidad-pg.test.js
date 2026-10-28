import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearHasherBcrypt } from '../../src/infra/seguridad/hasherBcrypt.js';
import { crearNotificadorMemoria } from '../../src/infra/memoria/notificadorMemoria.js';
import { peticion } from '../ayudas/app.js';

try {
  process.loadEnvFile('.env');
} catch {
  // Sin .env se usan las variables del proceso o se omiten las pruebas de PostgreSQL.
}

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-test-';

let pool = null;
let app = null;
let dbDisponible = false;

before(async () => {
  if (!DATABASE_URL) {
    return;
  }

  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test',
      PORT: '3000',
      PERSISTENCIA: 'postgres',
      DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      JWT_EMISOR: 'taxii-test',
      JWT_AUDIENCIA: 'taxii-test',
      JWT_TTL_ACCESO_SEGUNDOS: '900',
      JWT_TTL_REFRESCO_SEGUNDOS: '2592000',
      BCRYPT_COSTO: '4',
      CORS_ORIGENES: 'http://permitido.test',
      LOG_LEVEL: 'error',
      RATE_LIMIT_LOGIN_MAX: '100',
      RATE_LIMIT_LOGIN_VENTANA_MS: '60000',
      RECUPERACION_TTL_MS: '1800000',
      IDEMPOTENCIA_TTL_MS: '86400000',
      CONFIAR_EN_PROXY: 'false',
    });

    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });

    const notificador = crearNotificadorMemoria();
    const hasher = crearHasherBcrypt(4);
    const aplicacion = await crearAplicacion({
      entorno,
      dependencias: { pool, notificador, hasher },
    });

    await new Promise((resolve) => {
      app = aplicacion.app.listen(0, resolve);
    });
    app.baseUrl = `http://127.0.0.1:${app.address().port}`;
    app.aplicacion = aplicacion;
    app.notificador = notificador;
    app.hasher = hasher;

    dbDisponible = true;
  } catch (error) {
    console.error(`Pruebas de PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (app) {
    await new Promise((resolve) => app.close(resolve));
  }
  if (pool) {
    await pool.query(`DELETE FROM identidad.usuarios WHERE email LIKE $1`, [`${PREFIJO}%`]);
    await pool.query(`DELETE FROM identidad.idempotencia WHERE clave LIKE $1`, ['pg-%']);
    await pool.end();
  }
});

test('registro, login y perfil contra PostgreSQL', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const email = `${PREFIJO}basico@test.local`;
  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { email, nombre: 'Postgres Básico', contrasena: 'Segura123', rol: 'pasajero' },
  });
  assert.equal(registro.estado, 201);

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena: 'Segura123' },
  });
  assert.equal(login.estado, 200);

  const perfil = await peticion(app.baseUrl, '/auth/me', {
    token: login.cuerpo.tokens.acceso,
  });
  assert.equal(perfil.estado, 200);
  assert.equal(perfil.cuerpo.usuario.email, email);

  const { rows } = await pool.query(
    'SELECT rol, estado, hash_contrasena FROM identidad.usuarios WHERE email = $1',
    [email],
  );
  assert.equal(rows[0].rol, 'pasajero');
  assert.equal(rows[0].estado, 'activo');
  assert.match(rows[0].hash_contrasena, /^\$2[aby]\$/);
});

test('la restricción única de email produce 409', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const cuerpo = {
    email: `${PREFIJO}duplicado@test.local`,
    nombre: 'Duplicado',
    contrasena: 'Segura123',
    rol: 'pasajero',
  };

  assert.equal((await peticion(app.baseUrl, '/auth/registro', { method: 'POST', body: cuerpo })).estado, 201);
  const duplicado = await peticion(app.baseUrl, '/auth/registro', { method: 'POST', body: cuerpo });

  assert.equal(duplicado.estado, 409);
  assert.equal(duplicado.cuerpo.error.codigo, 'EMAIL_YA_REGISTRADO');
});

test('rota el refresco y revoca sesiones en la base', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const email = `${PREFIJO}sesion@test.local`;
  assert.equal(
    (
      await peticion(app.baseUrl, '/auth/registro', {
        method: 'POST',
        body: { email, nombre: 'Sesión', contrasena: 'Segura123', rol: 'pasajero' },
      })
    ).estado,
    201,
  );

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena: 'Segura123' },
  });

  const renovada = await peticion(app.baseUrl, '/auth/refresh', {
    method: 'POST',
    body: { refresco: login.cuerpo.tokens.refresco },
  });
  assert.equal(renovada.estado, 200);

  const reintento = await peticion(app.baseUrl, '/auth/refresh', {
    method: 'POST',
    body: { refresco: login.cuerpo.tokens.refresco },
  });
  assert.equal(reintento.estado, 401);

  const cierre = await peticion(app.baseUrl, '/auth/logout', {
    method: 'POST',
    token: renovada.cuerpo.tokens.acceso,
    body: {},
  });
  assert.equal(cierre.estado, 204);

  const revocada = await peticion(app.baseUrl, '/auth/me', {
    token: renovada.cuerpo.tokens.acceso,
  });
  assert.equal(revocada.estado, 401);
  assert.equal(revocada.cuerpo.error.codigo, 'SESION_REVOCADA');
});

test('la inyección SQL no afecta la consulta parametrizada', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const email = `${PREFIJO}admin@test.local`;
  assert.equal(
    (
      await peticion(app.baseUrl, '/auth/registro', {
        method: 'POST',
        body: { email, nombre: 'Inyección', contrasena: 'Segura123', rol: 'pasajero' },
      })
    ).estado,
    201,
  );

  const respuesta = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: `${email}' OR '1'='1`, contrasena: 'Cualquiera123' },
  });

  assert.equal(respuesta.estado, 401);
  assert.equal(respuesta.cuerpo.error.codigo, 'CREDENCIALES_INVALIDAS');
});

test('recuperación de contraseña contra PostgreSQL', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const email = `${PREFIJO}recuperacion@test.local`;
  assert.equal(
    (
      await peticion(app.baseUrl, '/auth/registro', {
        method: 'POST',
        body: { email, nombre: 'Recuperación', contrasena: 'Segura123', rol: 'pasajero' },
      })
    ).estado,
    201,
  );

  const solicitud = await peticion(app.baseUrl, '/auth/recuperacion', {
    method: 'POST',
    body: { email },
  });
  assert.equal(solicitud.estado, 202);

  const envio = app.notificador.ultimoPara(email);
  assert.ok(envio?.token);

  const confirmacion = await peticion(app.baseUrl, '/auth/recuperacion/confirmar', {
    method: 'POST',
    body: { token: envio.token, nuevaContrasena: 'NuevaClave123' },
  });
  assert.equal(confirmacion.estado, 200);

  const nueva = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena: 'NuevaClave123' },
  });
  assert.equal(nueva.estado, 200);
});

test('idempotencia del registro contra PostgreSQL', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const email = `${PREFIJO}idempotencia@test.local`;
  const cuerpo = { email, nombre: 'Idempotencia PG', contrasena: 'Segura123', rol: 'pasajero' };
  const headers = { 'idempotency-key': `pg-registro-${randomUUID()}` };

  const primera = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: cuerpo,
    headers,
  });
  const segunda = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: cuerpo,
    headers,
  });

  assert.equal(primera.estado, 201);
  assert.equal(segunda.estado, 201);
  assert.equal(segunda.cuerpo.usuario.id, primera.cuerpo.usuario.id);
  assert.equal(segunda.encabezados.get('idempotent-replayed'), 'true');

  const { rows } = await pool.query(
    'SELECT count(*)::int AS cantidad FROM identidad.usuarios WHERE email = $1',
    [email],
  );
  assert.equal(rows[0].cantidad, 1);
});
