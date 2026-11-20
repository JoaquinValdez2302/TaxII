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
const PREFIJO = 'pg-admin-m1-';
const CONTRASENA = 'Password123!';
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
    await pool.query('DELETE FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`]);
    aplicacion = await crearAplicacion({ entorno, dependencias: { pool } });
    servidor = aplicacion.app.listen(0);
    await new Promise((resolve) => servidor.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    disponible = true;
  } catch (error) {
    console.error(`Pruebas de /admin/usuarios con PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (pool) {
    // Las sesiones y tokens de recuperación tienen ON DELETE CASCADE.
    await pool.query('DELETE FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`]);
    await pool.end();
  }
});

async function insertarDirecto({ rol, email, nombre, estado = 'activo', creadoEn }) {
  const id = randomUUID();
  const hash = await aplicacion.hasher.hashear(CONTRASENA);
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
    [id, email, nombre, rol, hash, estado, creadoEn],
  );
  return { id, email, nombre };
}

async function crearUsuario(rol, {
  nombre = `Persona ${rol}`, estado = 'activo', creadoEn = new Date(),
} = {}) {
  const email = `${PREFIJO}${rol}-${randomUUID()}@test.local`;
  let usuario;

  if (rol === 'pasajero' || rol === 'chofer') {
    const registro = await peticion(baseUrl, '/auth/registro', {
      method: 'POST',
      body: { email, nombre, contrasena: CONTRASENA, rol },
    });
    assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
    usuario = { id: registro.cuerpo.usuario.id, email, nombre };
  } else {
    usuario = await insertarDirecto({ rol, email, nombre, creadoEn });
  }

  await pool.query(
    `UPDATE identidad.usuarios
        SET estado = $2, creado_en = $3, actualizado_en = $3
      WHERE id = $1`,
    [usuario.id, estado, creadoEn],
  );
  usuario.estado = estado;
  usuario.creadoEn = creadoEn;

  let token = null;
  if (estado === 'activo') {
    const login = await peticion(baseUrl, '/auth/login', {
      method: 'POST', body: { email, contrasena: CONTRASENA },
    });
    assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
    token = login.cuerpo.tokens.acceso;
  }

  return { ...usuario, token };
}

async function consultar(query, token) {
  return peticion(baseUrl, `/admin/usuarios?${query}`, { token });
}

test('M1 PostgreSQL: /admin/usuarios filtra, ordena y pagina con SQL real', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const admin = await crearUsuario('administrador', {
    nombre: 'Administradora M1', creadoEn: new Date('2025-01-01T10:00:00.000Z'),
  });
  const pasajero = await crearUsuario('pasajero', {
    nombre: 'Pasajero M1', creadoEn: new Date('2026-01-02T10:00:00.000Z'),
  });
  const chofer = await crearUsuario('chofer', {
    nombre: 'Chofer M1', creadoEn: new Date('2026-01-02T10:00:00.000Z'),
  });
  const operador = await crearUsuario('operador', {
    nombre: 'Operador M1', estado: 'bloqueado',
    creadoEn: new Date('2026-01-03T10:00:00.000Z'),
  });
  const porcentaje = await crearUsuario('pasajero', {
    nombre: 'Cien%Literal', creadoEn: new Date('2026-01-04T10:00:00.000Z'),
  });
  const guion = await crearUsuario('pasajero', {
    nombre: 'Guion_Bajo', creadoEn: new Date('2026-01-05T10:00:00.000Z'),
  });

  // Dos usuarios comparten creado_en: el desempate por id DESC debe ser estable.
  await pool.query(
    'UPDATE identidad.usuarios SET creado_en = $2, actualizado_en = $2 WHERE id = ANY($1::uuid[])',
    [[pasajero.id, chofer.id], new Date('2026-01-02T10:00:00.000Z')],
  );

  const { rows: conteo } = await pool.query(
    'SELECT count(*)::integer AS total FROM identidad.usuarios WHERE email LIKE $1',
    [`${PREFIJO}%`],
  );
  assert.equal(conteo[0].total, 6);

  const primera = await consultar(`buscar=${encodeURIComponent(PREFIJO)}&limite=2`, admin.token);
  assert.equal(primera.estado, 200, JSON.stringify(primera.cuerpo));
  assert.equal(primera.cuerpo.total, 6);
  assert.equal(primera.cuerpo.siguienteCursor, '2');
  assert.deepEqual(
    primera.cuerpo.usuarios.map((usuario) => usuario.id),
    [guion.id, porcentaje.id],
  );

  const [primero] = primera.cuerpo.usuarios;
  assert.deepEqual(Object.keys(primero).sort(), [
    'actualizadoEn', 'creadoEn', 'email', 'estado', 'id', 'nombre', 'rol',
  ]);
  assert.equal(primero.email, guion.email);
  assert.equal(primero.nombre, 'Guion_Bajo');
  assert.equal(primero.rol, 'pasajero');
  assert.equal(primero.estado, 'activo');
  assert.equal(primero.creadoEn, '2026-01-05T10:00:00.000Z');
  assert.equal(primero.actualizadoEn, '2026-01-05T10:00:00.000Z');

  const segunda = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&limite=2&cursor=2`, admin.token,
  );
  assert.equal(segunda.estado, 200);
  assert.equal(segunda.cuerpo.total, 6);
  assert.equal(segunda.cuerpo.siguienteCursor, '4');
  assert.deepEqual(
    segunda.cuerpo.usuarios.map((usuario) => usuario.id),
    [operador.id, [pasajero.id, chofer.id].sort().reverse()[0]],
  );
  assert.equal(segunda.cuerpo.usuarios[0].estado, 'bloqueado');

  const tercera = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&limite=2&cursor=4`, admin.token,
  );
  assert.equal(tercera.estado, 200);
  assert.equal(tercera.cuerpo.siguienteCursor, null);
  assert.deepEqual(
    tercera.cuerpo.usuarios.map((usuario) => usuario.id),
    [[pasajero.id, chofer.id].sort().reverse()[1], admin.id],
  );

  const fueraDeRango = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&limite=2&cursor=99`, admin.token,
  );
  assert.equal(fueraDeRango.estado, 200);
  assert.deepEqual(fueraDeRango.cuerpo.usuarios, []);
  assert.equal(fueraDeRango.cuerpo.siguienteCursor, null);
  assert.equal(fueraDeRango.cuerpo.total, 6);

  const pasajeros = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&rol=pasajero`, admin.token,
  );
  assert.equal(pasajeros.estado, 200);
  assert.equal(pasajeros.cuerpo.total, 3);

  const bloqueados = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&estado=bloqueado`, admin.token,
  );
  assert.equal(bloqueados.estado, 200);
  assert.equal(bloqueados.cuerpo.total, 1);
  assert.equal(bloqueados.cuerpo.usuarios[0].id, operador.id);

  const combinados = await consultar(
    `buscar=${encodeURIComponent(PREFIJO)}&rol=pasajero&estado=bloqueado`, admin.token,
  );
  assert.equal(combinados.estado, 200);
  assert.equal(combinados.cuerpo.total, 0);
  assert.deepEqual(combinados.cuerpo.usuarios, []);

  const porNombre = await consultar(
    `buscar=${encodeURIComponent('pAsAjErO m1')}`, admin.token,
  );
  assert.equal(porNombre.estado, 200);
  assert.equal(porNombre.cuerpo.total, 1);
  assert.equal(porNombre.cuerpo.usuarios[0].id, pasajero.id);

  const soloPorcentaje = await consultar(
    `buscar=${encodeURIComponent('%')}`, admin.token,
  );
  assert.equal(soloPorcentaje.estado, 200);
  assert.equal(soloPorcentaje.cuerpo.total, 1);
  assert.equal(soloPorcentaje.cuerpo.usuarios[0].id, porcentaje.id);

  const literalPorcentaje = await consultar(
    `buscar=${encodeURIComponent('cien%literal')}`, admin.token,
  );
  assert.equal(literalPorcentaje.estado, 200);
  assert.equal(literalPorcentaje.cuerpo.total, 1);
  assert.equal(literalPorcentaje.cuerpo.usuarios[0].id, porcentaje.id);

  const soloGuion = await consultar(
    `buscar=${encodeURIComponent('_')}`, admin.token,
  );
  assert.equal(soloGuion.estado, 200);
  assert.equal(soloGuion.cuerpo.total, 1);
  assert.equal(soloGuion.cuerpo.usuarios[0].id, guion.id);

  const inyeccion = await consultar(
    `buscar=${encodeURIComponent("' OR 1=1 --")}`, admin.token,
  );
  assert.equal(inyeccion.estado, 200);
  assert.equal(inyeccion.cuerpo.total, 0);

  const cursorInvalido = await consultar('cursor=no-es-un-numero', admin.token);
  assert.equal(cursorInvalido.estado, 400);
  assert.equal(cursorInvalido.cuerpo.error.codigo, 'CURSOR_INVALIDO');

  const limiteInvalido = await consultar('limite=101', admin.token);
  assert.equal(limiteInvalido.estado, 400);
  assert.equal(limiteInvalido.cuerpo.error.codigo, 'LIMITE_INVALIDO');

  const filtroInvalido = await consultar('rol=superadmin', admin.token);
  assert.equal(filtroInvalido.estado, 400);
  assert.equal(filtroInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const campoDesconocido = await consultar('orden=desc', admin.token);
  assert.equal(campoDesconocido.estado, 400);
  assert.equal(campoDesconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const serializado = JSON.stringify([primera.cuerpo, segunda.cuerpo, tercera.cuerpo]);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'refresh_hash', 'tokens', 'sesion',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
