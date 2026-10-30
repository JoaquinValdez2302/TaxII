import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearHasherBcrypt } from '../../src/infra/seguridad/hasherBcrypt.js';
import { crearNotificadorMemoria } from '../../src/infra/memoria/notificadorMemoria.js';
import { crearServicioViajesMemoria } from '../../src/infra/memoria/clientes/servicioViajesMemoria.js';
import { peticion } from '../ayudas/app.js';

try {
  process.loadEnvFile('.env');
} catch {
  // Sin .env se usan las variables del proceso o se omiten las pruebas de PostgreSQL.
}

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-clientes-';

let pool = null;
let app = null;
let servicioViajes = null;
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
    servicioViajes = crearServicioViajesMemoria();
    const aplicacion = await crearAplicacion({
      entorno,
      dependencias: { pool, notificador, hasher, servicioViajes },
    });

    await new Promise((resolve) => {
      app = aplicacion.app.listen(0, resolve);
    });
    app.baseUrl = `http://127.0.0.1:${app.address().port}`;
    app.aplicacion = aplicacion;

    dbDisponible = true;
  } catch (error) {
    console.error(`Pruebas de PostgreSQL de clientes omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (app) {
    await new Promise((resolve) => app.close(resolve));
  }
  if (pool) {
    await pool.query(
      `DELETE FROM clientes.perfiles
        WHERE usuario_id IN (SELECT id FROM identidad.usuarios WHERE email LIKE $1)`,
      [`${PREFIJO}%`],
    );
    await pool.query(`DELETE FROM identidad.usuarios WHERE email LIKE $1`, [`${PREFIJO}%`]);
    await pool.query(`DELETE FROM identidad.idempotencia WHERE clave LIKE $1`, [
      `${PREFIJO}%`,
    ]);
    await pool.end();
  }
});

async function registrarYEntrar(email) {
  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: {
      email,
      nombre: 'Cliente PostgreSQL',
      contrasena: 'Segura123',
      rol: 'pasajero',
    },
  });
  assert.equal(registro.estado, 201);

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena: 'Segura123' },
  });
  assert.equal(login.estado, 200);

  return {
    usuario: login.cuerpo.usuario,
    token: login.cuerpo.tokens.acceso,
  };
}

test('perfil, direcciones y preferencias persisten en PostgreSQL', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const sesion = await registrarYEntrar(`${PREFIJO}perfil-${randomUUID()}@test.local`);

  const perfil = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { telefono: '+54 11 5555-1234', fechaNacimiento: '1990-01-02' },
  });
  assert.equal(perfil.estado, 200);
  assert.equal(perfil.cuerpo.perfil.fechaNacimiento, '1990-01-02');

  const { rows } = await pool.query(
    `SELECT telefono, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento
       FROM clientes.perfiles
      WHERE usuario_id = $1`,
    [sesion.usuario.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].telefono, '+54 11 5555-1234');
  assert.equal(rows[0].fecha_nacimiento, '1990-01-02');

  const direccion = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token: sesion.token,
    headers: { 'Idempotency-Key': `${PREFIJO}direccion-${randomUUID()}` },
    body: {
      etiqueta: 'Casa',
      direccion: 'Av. Siempre Viva 742',
      tipo: 'ambos',
      latitud: -34.6,
      longitud: -58.4,
      favorita: true,
    },
  });
  assert.equal(direccion.estado, 201);

  const duplicada = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token: sesion.token,
    body: { etiqueta: 'casa', direccion: 'Otra dirección' },
  });
  assert.equal(duplicada.estado, 409);
  assert.equal(duplicada.cuerpo.error.codigo, 'DIRECCION_ETIQUETA_DUPLICADA');

  const listado = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    token: sesion.token,
  });
  assert.equal(listado.estado, 200);
  assert.equal(listado.cuerpo.direcciones.length, 1);
  assert.equal(listado.cuerpo.direcciones[0].latitud, -34.6);

  const preferencias = await peticion(app.baseUrl, '/clientes/me/preferencias', {
    method: 'PUT',
    token: sesion.token,
    body: {
      tipoVehiculo: 'auto',
      canalComunicacion: 'push',
      requiereAccesibilidad: true,
      detalleAccesibilidad: 'Silla de ruedas',
    },
  });
  assert.equal(preferencias.estado, 200);

  const consultadas = await peticion(app.baseUrl, '/clientes/me/preferencias', {
    token: sesion.token,
  });
  assert.equal(consultadas.cuerpo.preferencias.tipoVehiculo, 'auto');
  assert.equal(consultadas.cuerpo.preferencias.canalComunicacion, 'push');
  assert.equal(consultadas.cuerpo.preferencias.detalleAccesibilidad, 'Silla de ruedas');
});

test('la calificación es única por cliente y viaje en PostgreSQL', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const sesion = await registrarYEntrar(`${PREFIJO}viaje-${randomUUID()}@test.local`);
  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: {},
  });

  const viajeId = randomUUID();
  const conductorId = randomUUID();
  servicioViajes.agregarViaje({
    id: viajeId,
    usuarioId: sesion.usuario.id,
    conductorId,
    estado: 'finalizado',
    finalizadoEn: new Date(),
  });

  const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token: sesion.token,
    headers: { 'Idempotency-Key': `${PREFIJO}calificacion-${randomUUID()}` },
    body: { viajeId, puntaje: 5, comentario: 'Excelente' },
  });
  assert.equal(calificacion.estado, 201);
  assert.equal(calificacion.cuerpo.calificacion.conductorId, conductorId);

  const duplicada = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token: sesion.token,
    body: { viajeId, puntaje: 4 },
  });
  assert.equal(duplicada.estado, 409);
  assert.equal(duplicada.cuerpo.error.codigo, 'CALIFICACION_DUPLICADA');

  const { rows } = await pool.query(
    `SELECT puntaje, comentario
       FROM clientes.calificaciones
      WHERE viaje_id = $1`,
    [viajeId],
  );
  assert.deepEqual(rows, [{ puntaje: 5, comentario: 'Excelente' }]);
});

test('las etiquetas con SQL se guardan como texto y no alteran las tablas', async (t) => {
  if (!dbDisponible) {
    return t.skip('DATABASE_URL no disponible');
  }

  const sesion = await registrarYEntrar(`${PREFIJO}sql-${randomUUID()}@test.local`);
  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: {},
  });

  const etiqueta = "Casa'; DROP TABLE clientes.direcciones; --";
  const creada = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token: sesion.token,
    body: { etiqueta, direccion: 'Calle 1' },
  });
  assert.equal(creada.estado, 201);

  const listado = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    token: sesion.token,
  });
  assert.equal(listado.cuerpo.direcciones[0].etiqueta, etiqueta);

  const { rows } = await pool.query(
    "SELECT to_regclass('clientes.direcciones') AS tabla",
  );
  assert.ok(rows[0].tabla);
});
