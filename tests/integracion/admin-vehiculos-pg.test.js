import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion } from '../../src/composicion.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { peticion } from '../ayudas/app.js';

try { process.loadEnvFile('.env'); } catch { /* Se omite PostgreSQL sin configuración. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-admin-vehiculos-';
let pool;
let servidor;
let aplicacion;
let baseUrl;
let disponible = false;

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test', PERSISTENCIA: 'postgres', DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      BCRYPT_COSTO: '4',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    await pool.query(
      `DELETE FROM conductores.perfiles
        WHERE usuario_id IN (SELECT id FROM identidad.usuarios WHERE email LIKE $1)`,
      [`${PREFIJO}%`],
    );
    await pool.query('DELETE FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`]);
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas de /admin/vehiculos con PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    const { rows } = await pool.query(
      'SELECT id FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`],
    );
    const ids = rows.map((fila) => fila.id);
    if (ids.length) {
      await pool.query(
        'DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids],
      );
      await pool.query('DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])', [ids]);
    }
    await pool.end();
  }
});

async function crearUsuario(rol) {
  const email = `${PREFIJO}${randomUUID()}@test.local`;
  if (rol === 'administrador') {
    const id = randomUUID();
    const hash = await aplicacion.hasher.hashear('Password123!');
    await pool.query(
      `INSERT INTO identidad.usuarios (id,email,nombre,rol,hash_contrasena,estado,creado_en,actualizado_en)
       VALUES ($1,$2,'Admin cola vehículos','administrador',$3,'activo',NOW(),NOW())`,
      [id, email, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST',
      body: { email, nombre: 'Chofer M3', contrasena: 'Password123!', rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuarioId: login.cuerpo.usuario.id, email, token: login.cuerpo.tokens.acceso };
}

async function solicitar(ruta, token, body, method = 'PUT') {
  return peticion(baseUrl, ruta, { method, token, body });
}

async function crearVehiculo(token, patente) {
  const respuesta = await solicitar('/conductores/me/vehiculos', token, {
    tipo: 'auto', patente, marca: 'Toyota', modelo: 'Etios',
    anio: 2020, capacidadPasajeros: 4, accesible: false,
  }, 'POST');
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.vehiculo.id;
}

async function guardarDocumento(token, vehiculoId, tipo, venceEn) {
  const ruta = tipo === 'licencia'
    ? '/conductores/me/documentos/licencia'
    : `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`;
  const respuesta = await solicitar(ruta, token, {
    referencia: `referencia-${tipo}`,
    venceEn,
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
}

async function fijarVehiculo(vehiculoId, { estado, motivo = null, creadoEn }) {
  await pool.query(
    `UPDATE conductores.vehiculos
        SET estado_habilitacion=$2, motivo_habilitacion=$3, creado_en=$4, actualizado_en=$4
      WHERE id=$1`,
    [vehiculoId, estado, motivo, creadoEn],
  );
}

async function totalEnBase(usuarioId) {
  const { rows } = await pool.query(
    `SELECT count(*)::integer AS total
       FROM conductores.vehiculos v
       JOIN conductores.perfiles p ON p.id = v.conductor_id
      WHERE p.usuario_id = $1`,
    [usuarioId],
  );
  return rows[0].total;
}

test('M3 PostgreSQL: la cola de vehículos filtra, cuenta, ordena y compone identidad', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador');
  const chofer = await crearUsuario('chofer');
  assert.equal((await solicitar('/conductores/me', chofer.token, {
    telefono: '+54 11 7777-7777',
  })).estado, 200);

  const patenteA = `A${randomUUID().slice(0, 7)}`.toUpperCase();
  const patenteB = `B${randomUUID().slice(0, 7)}`.toUpperCase();
  const vehiculoA = await crearVehiculo(chofer.token, patenteA);
  const vehiculoB = await crearVehiculo(chofer.token, patenteB);

  await guardarDocumento(chofer.token, null, 'licencia', '2090-12-31');
  await guardarDocumento(chofer.token, vehiculoA, 'seguro', '2090-12-31');
  await guardarDocumento(chofer.token, vehiculoA, 'cedula', '2090-12-31');
  await guardarDocumento(chofer.token, vehiculoB, 'seguro', '2000-01-01');
  await guardarDocumento(chofer.token, vehiculoB, 'cedula', '2000-01-01');

  await fijarVehiculo(vehiculoA, {
    estado: 'observado',
    motivo: 'Revisar cédula del conductor',
    creadoEn: '1900-01-01T00:00:00.000Z',
  });
  await fijarVehiculo(vehiculoB, {
    estado: 'pendiente',
    creadoEn: '1900-01-02T00:00:00.000Z',
  });

  assert.equal(await totalEnBase(chofer.usuarioId), 2);

  const primera = await solicitar(
    `/admin/vehiculos?conductorUsuarioId=${chofer.usuarioId}&limite=1`,
    admin.token, undefined, 'GET',
  );
  assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
  assert.equal(primera.cuerpo.total, 2);
  assert.equal(primera.cuerpo.siguienteCursor, '1');
  assert.equal(primera.cuerpo.vehiculos.length, 1);

  const primero = primera.cuerpo.vehiculos[0];
  assert.deepEqual(Object.keys(primero).sort(), [
    'accesible', 'actualizadoEn', 'anio', 'capacidadPasajeros', 'cedulaVigente',
    'conductorNombre', 'conductorUsuarioId', 'creadoEn', 'documentacionCompleta',
    'estadoHabilitacion', 'id', 'licenciaVigente', 'marca', 'modelo',
    'motivoHabilitacion', 'patente', 'seguroVigente', 'tipo',
  ]);
  assert.equal(primero.id, vehiculoA);
  assert.equal(primero.patente, patenteA);
  assert.equal(primero.conductorUsuarioId, chofer.usuarioId);
  assert.equal(primero.conductorNombre, 'Chofer M3');
  assert.equal(primero.estadoHabilitacion, 'observado');
  assert.equal(primero.motivoHabilitacion, 'Revisar cédula del conductor');
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.seguroVigente, true);
  assert.equal(primero.cedulaVigente, true);
  assert.equal(primero.documentacionCompleta, true);
  assert.equal(primero.creadoEn, '1900-01-01T00:00:00.000Z');

  const segunda = await solicitar(
    `/admin/vehiculos?conductorUsuarioId=${chofer.usuarioId}&limite=1&cursor=1`,
    admin.token, undefined, 'GET',
  );
  assert.equal(segunda.estado, 200, JSON.stringify(segunda.cuerpo));
  assert.equal(segunda.cuerpo.total, 2);
  assert.equal(segunda.cuerpo.siguienteCursor, null);
  const segundo = segunda.cuerpo.vehiculos[0];
  assert.equal(segundo.id, vehiculoB);
  assert.equal(segundo.patente, patenteB);
  assert.equal(segundo.estadoHabilitacion, 'pendiente');
  assert.equal(segundo.licenciaVigente, true);
  assert.equal(segundo.seguroVigente, false);
  assert.equal(segundo.cedulaVigente, false);
  assert.equal(segundo.documentacionCompleta, false);

  // La regla es inclusiva: un documento que vence hoy (UTC) sigue vigente.
  const hoy = new Date().toISOString().slice(0, 10);
  await pool.query(
    `UPDATE conductores.documentos SET vence_en = $2
      WHERE vehiculo_id = $1 AND tipo IN ('seguro', 'cedula')`,
    [vehiculoB, hoy],
  );
  const venceHoy = await solicitar(
    `/admin/vehiculos?conductorUsuarioId=${chofer.usuarioId}&estadoHabilitacion=pendiente`,
    admin.token, undefined, 'GET',
  );
  assert.equal(venceHoy.estado, 200);
  assert.equal(venceHoy.cuerpo.vehiculos[0].seguroVigente, true);
  assert.equal(venceHoy.cuerpo.vehiculos[0].cedulaVigente, true);
  assert.equal(venceHoy.cuerpo.vehiculos[0].documentacionCompleta, true);

  const pendientes = await solicitar(
    `/admin/vehiculos?conductorUsuarioId=${chofer.usuarioId}&estadoHabilitacion=pendiente`,
    admin.token, undefined, 'GET',
  );
  assert.equal(pendientes.estado, 200);
  assert.equal(pendientes.cuerpo.total, 1);
  assert.equal(pendientes.cuerpo.vehiculos[0].id, vehiculoB);

  const observados = await solicitar(
    `/admin/vehiculos?conductorUsuarioId=${chofer.usuarioId}&estadoHabilitacion=observado`,
    admin.token, undefined, 'GET',
  );
  assert.equal(observados.estado, 200);
  assert.equal(observados.cuerpo.total, 1);
  assert.equal(observados.cuerpo.vehiculos[0].id, vehiculoA);

  const cursorInvalido = await solicitar('/admin/vehiculos?cursor=no-es-un-numero',
    admin.token, undefined, 'GET');
  assert.equal(cursorInvalido.estado, 400);
  assert.equal(cursorInvalido.cuerpo.error.codigo, 'CURSOR_INVALIDO');

  const limiteInvalido = await solicitar('/admin/vehiculos?limite=101',
    admin.token, undefined, 'GET');
  assert.equal(limiteInvalido.estado, 400);
  assert.equal(limiteInvalido.cuerpo.error.codigo, 'LIMITE_INVALIDO');

  const serializado = JSON.stringify(primera.cuerpo);
  for (const prohibido of ['hashContrasena', 'contrasena', 'referencia', 'documentos']) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
