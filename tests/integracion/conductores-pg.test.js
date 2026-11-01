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
const PREFIJO = 'pg-m3-';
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
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M3/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    const { rows } = await pool.query('SELECT id FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`]);
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      await pool.query('DELETE FROM conductores.perfiles WHERE usuario_id = ANY($1::uuid[])', [ids]);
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
       VALUES ($1,$2,'Admin M3','administrador',$3,'activo',NOW(),NOW())`,
      [id, email, hash],
    );
  } else {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST', body: { email, nombre: 'Chofer M3', contrasena: 'Password123!', rol },
    });
    assert.equal(registro.estado, 201);
  }
  const login = await peticion(baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200);
  return { usuarioId: login.cuerpo.usuario.id, token: login.cuerpo.tokens.acceso };
}

async function solicitar(ruta, token, body, method = 'PUT') {
  return peticion(baseUrl, ruta, { method, token, body });
}

test('M3 PostgreSQL: documentos, habilitaciones y cincuenta reservas atómicas', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const chofer = await crearUsuario('chofer');
  const admin = await crearUsuario('administrador');
  assert.equal((await solicitar('/conductores/me', chofer.token, {})).estado, 200);
  const vehiculo = await solicitar('/conductores/me/vehiculos', chofer.token, {
    tipo: 'auto', patente: `P${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
    marca: 'Toyota', modelo: 'Etios', anio: 2020, capacidadPasajeros: 4,
  }, 'POST');
  assert.equal(vehiculo.estado, 201);
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  const doc = { referencia: 'ref-prueba', venceEn: '2090-12-31' };
  assert.equal((await solicitar('/conductores/me/documentos/licencia', chofer.token, doc)).estado, 200);
  for (const tipo of ['seguro', 'cedula']) {
    assert.equal((await solicitar(`/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`,
      chofer.token, doc)).estado, 200);
  }
  assert.equal((await solicitar(`/conductores/${chofer.usuarioId}/habilitacion`, admin.token,
    { estado: 'habilitado', motivo: 'Licencia revisada' }, 'PATCH')).estado, 200);
  assert.equal((await solicitar(`/conductores/vehiculos/${vehiculoId}/habilitacion`, admin.token,
    { estado: 'habilitado', motivo: 'Vehículo revisado' }, 'PATCH')).estado, 200);
  assert.equal((await solicitar('/conductores/me/disponibilidad', chofer.token,
    { conectado: true, disponible: true, vehiculoId })).estado, 200);

  const resultados = await Promise.all(Array.from({ length: 50 }, () =>
    aplicacion.casosConductores.reservar({ usuarioId: chofer.usuarioId, tipo: 'auto', plazas: 2 })));
  assert.equal(resultados.filter(Boolean).length, 1);
  assert.equal(await aplicacion.casosConductores.ocupar({ usuarioId: chofer.usuarioId }), true);
  assert.equal(await aplicacion.casosConductores.liberar({ usuarioId: chofer.usuarioId }), true);

  const { rows } = await pool.query(
    'SELECT estado_operativo FROM conductores.perfiles WHERE usuario_id = $1', [chofer.usuarioId],
  );
  assert.equal(rows[0].estado_operativo, 'no_disponible');

  const revision = await solicitar(`/conductores/vehiculos/${vehiculoId}/habilitacion`, admin.token,
    { estado: 'suspendido', motivo: 'Revisión pendiente' }, 'PATCH');
  assert.equal(revision.estado, 200);
  assert.equal((await aplicacion.casosConductores.evaluarCandidato({
    usuarioId: chofer.usuarioId,
  })).elegible, false);
});

test('M3 PostgreSQL: la patente única rechaza duplicados entre conductores', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');
  const primero = await crearUsuario('chofer');
  const segundo = await crearUsuario('chofer');
  await solicitar('/conductores/me', primero.token, {});
  await solicitar('/conductores/me', segundo.token, {});
  const patente = `Q${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  const vehiculo = {
    tipo: 'moto', patente, marca: 'Honda', modelo: 'Wave',
    anio: 2021, capacidadPasajeros: 1,
  };
  assert.equal((await solicitar('/conductores/me/vehiculos', primero.token, vehiculo, 'POST')).estado, 201);
  const duplicado = await solicitar('/conductores/me/vehiculos', segundo.token, vehiculo, 'POST');
  assert.equal(duplicado.estado, 409);
  assert.equal(duplicado.cuerpo.error.codigo, 'PATENTE_DUPLICADA');
});
