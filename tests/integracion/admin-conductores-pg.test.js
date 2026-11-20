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
const PREFIJO = 'pg-admin-m3-';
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
    console.error(`Pruebas de /admin/conductores con PostgreSQL omitidas: ${error.message}`);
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
       VALUES ($1,$2,'Admin cola M3','administrador',$3,'activo',NOW(),NOW())`,
      [id, email, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST', body: { email, nombre: 'Chofer M3', contrasena: 'Password123!', rol },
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

async function totalEnBase(filtros = '') {
  const { rows } = await pool.query(
    `SELECT count(*)::integer AS total FROM conductores.perfiles p ${filtros}`,
  );
  return rows[0].total;
}

test('M3 PostgreSQL: la cola administrativa filtra, cuenta y pagina con identidad compuesta', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador');

  const chofer1 = await crearUsuario('chofer');
  assert.equal((await solicitar('/conductores/me', chofer1.token, {
    telefono: '+54 11 1111-1111',
  })).estado, 200);
  const vehiculo1 = await crearVehiculo(chofer1.token, `P${randomUUID().slice(0, 7)}`);
  await crearVehiculo(chofer1.token, `Q${randomUUID().slice(0, 7)}`);
  assert.equal((await solicitar('/conductores/me/documentos/licencia', chofer1.token, {
    referencia: 'licencia-col-vigente', venceEn: '2090-12-31',
  })).estado, 200);

  const chofer2 = await crearUsuario('chofer');
  assert.equal((await solicitar('/conductores/me', chofer2.token, {
    telefono: '+54 11 2222-2222',
  })).estado, 200);
  await crearVehiculo(chofer2.token, `R${randomUUID().slice(0, 7)}`);
  assert.equal((await solicitar('/conductores/me/documentos/licencia', chofer2.token, {
    referencia: 'licencia-col-vencida', venceEn: '2000-01-01',
  })).estado, 200);

  const chofer3 = await crearUsuario('chofer');
  assert.equal((await solicitar('/conductores/me', chofer3.token, {
    telefono: '+54 11 3333-3333',
  })).estado, 200);

  // Preparación del caso: fechas antiguas para que los tres queden primero en la cola.
  const fechas = ['1900-01-01T00:00:00.000Z', '1900-01-02T00:00:00.000Z', '1900-01-03T00:00:00.000Z'];
  for (const [indice, chofer] of [chofer1, chofer2, chofer3].entries()) {
    await pool.query(
      `UPDATE conductores.perfiles
          SET estado_habilitacion='observado', estado_operativo=$2,
              creado_en=$3, actualizado_en=$3
        WHERE usuario_id=$1`,
      [chofer.usuarioId, ['desconectado', 'disponible', 'no_disponible'][indice], fechas[indice]],
    );
  }
  await pool.query('UPDATE identidad.usuarios SET estado=$2 WHERE id=$1', [chofer3.usuarioId, 'bloqueado']);
  await pool.query(
    "UPDATE conductores.vehiculos SET estado_habilitacion='habilitado' WHERE id=$1", [vehiculo1],
  );

  const totalEsperado = await totalEnBase("WHERE p.estado_habilitacion='observado'");
  assert.ok(totalEsperado >= 3);

  const primera = await solicitar('/admin/conductores?estadoHabilitacion=observado&limite=1',
    admin.token, undefined, 'GET');
  assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
  assert.equal(primera.cuerpo.total, totalEsperado);
  assert.equal(primera.cuerpo.conductores.length, 1);
  assert.equal(primera.cuerpo.conductores[0].usuarioId, chofer1.usuarioId);
  assert.equal(primera.cuerpo.siguienteCursor, '1');

  const primero = primera.cuerpo.conductores[0];
  assert.equal(primero.nombre, 'Chofer M3');
  assert.equal(primero.email, chofer1.email);
  assert.equal(primero.telefono, '+54 11 1111-1111');
  assert.equal(primero.estadoUsuario, 'activo');
  assert.equal(primero.estadoHabilitacion, 'observado');
  assert.equal(primero.motivoHabilitacion, null);
  assert.equal(primero.estadoOperativo, 'desconectado');
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.vehiculos, 2);
  assert.equal(primero.vehiculosPendientes, 1);
  assert.equal(primero.creadoEn, '1900-01-01T00:00:00.000Z');

  const segunda = await solicitar('/admin/conductores?estadoHabilitacion=observado&limite=1&cursor=1',
    admin.token, undefined, 'GET');
  assert.equal(segunda.estado, 200);
  assert.equal(segunda.cuerpo.total, totalEsperado);
  assert.equal(segunda.cuerpo.conductores[0].usuarioId, chofer2.usuarioId);
  assert.equal(segunda.cuerpo.conductores[0].licenciaVigente, false);
  assert.equal(segunda.cuerpo.conductores[0].vehiculos, 1);
  assert.equal(segunda.cuerpo.conductores[0].vehiculosPendientes, 1);
  assert.equal(segunda.cuerpo.siguienteCursor, '2');

  const tercera = await solicitar('/admin/conductores?estadoHabilitacion=observado&limite=1&cursor=2',
    admin.token, undefined, 'GET');
  assert.equal(tercera.estado, 200);
  assert.equal(tercera.cuerpo.conductores[0].usuarioId, chofer3.usuarioId);
  assert.equal(tercera.cuerpo.conductores[0].estadoUsuario, 'bloqueado');
  assert.equal(tercera.cuerpo.conductores[0].vehiculos, 0);
  assert.equal(tercera.cuerpo.conductores[0].licenciaVigente, false);

  const totalDisponibles = await totalEnBase(
    "WHERE p.estado_habilitacion='observado' AND p.estado_operativo='disponible'",
  );
  const disponibles = await solicitar(
    '/admin/conductores?estadoHabilitacion=observado&estadoOperativo=disponible',
    admin.token, undefined, 'GET',
  );
  assert.equal(disponibles.estado, 200);
  assert.equal(disponibles.cuerpo.total, totalDisponibles);
  assert.ok(disponibles.cuerpo.conductores.some((fila) => fila.usuarioId === chofer2.usuarioId));

  const cursorInvalido = await solicitar('/admin/conductores?cursor=no-es-un-numero',
    admin.token, undefined, 'GET');
  assert.equal(cursorInvalido.estado, 400);
  assert.equal(cursorInvalido.cuerpo.error.codigo, 'CURSOR_INVALIDO');

  const serializado = JSON.stringify(primera.cuerpo);
  assert.equal(serializado.includes('hashContrasena'), false);
  assert.equal(serializado.includes('contrasena'), false);
  assert.equal(serializado.includes('referencia'), false);
});
