import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioMetodosPagoPg } from '../../src/infra/db/tarifas/repositorioMetodosPagoPg.js';
import { crearRepositorioMetodosPagoMemoria } from '../../src/infra/memoria/tarifas/repositorioMetodosPagoMemoria.js';
import { MetodoPago } from '../../src/dominio/tarifas/modelos.js';
import { MAXIMO_METODOS_PAGO } from '../../src/dominio/tarifas/valores.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-pago-';

let pool;
let repositorio;
let memoria;
let disponible = false;
const usuariosCreados = new Set();

async function restaurar() {
  if (!pool || usuariosCreados.size === 0) return;
  const ids = [...usuariosCreados];
  await pool.query(
    'DELETE FROM tarifas.metodos_pago WHERE usuario_id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  usuariosCreados.clear();
}

/** Usuario de prueba con email prefijado; el esquema `tarifas` no tiene FK a identidad. */
async function usuarioDePrueba() {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, 'Usuario M7 pagos', 'pasajero', 'hash-solo-de-prueba', 'activo', NOW(), NOW())`,
    [id, `${PREFIJO}${randomUUID()}@test.local`],
  );
  usuariosCreados.add(id);
  return id;
}

function metodoDePrueba(usuarioId, {
  marca = 'visa',
  ultimos4 = '4242',
  referencia = 'sim-visa-4242',
  alias = 'Personal',
  creadoEn = new Date(),
} = {}) {
  return new MetodoPago({
    id: randomUUID(),
    usuarioId,
    tipo: 'tarjeta_simulada',
    marca,
    ultimos4,
    token: referencia,
    alias,
    predeterminado: false,
    estado: 'activo',
    creadoEn,
    actualizadoEn: creadoEn,
  });
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    pool = crearPool({ DATABASE_URL });
    await aplicarMigraciones(pool, { registrar: () => {} });
    repositorio = crearRepositorioMetodosPagoPg(pool);
    memoria = crearRepositorioMetodosPagoMemoria();
    await restaurar();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M7/pagos/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await restaurar();
  await pool.end();
});

test('la migración 019 crea la tabla y el índice único de predeterminado activo', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const { rows } = await pool.query(
    `SELECT to_regclass('tarifas.metodos_pago') AS tabla`,
  );
  assert.ok(rows[0].tabla, 'falta tarifas.metodos_pago');

  const { rows: indices } = await pool.query(
    `SELECT indexname, indexdef
       FROM pg_indexes
      WHERE schemaname = 'tarifas' AND tablename = 'metodos_pago'`,
  );
  const definicion = indices.map((indice) => indice.indexdef).join('\n');
  assert.match(definicion, /UNIQUE INDEX/i);
  assert.match(definicion, /predeterminado/i);
  assert.match(definicion, /estado = 'activo'/i);
  assert.match(definicion, /usuario_id, creado_en DESC, id DESC/i);
});

test('el primer método es predeterminado y el tope de diez se aplica en PostgreSQL',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const usuarioId = await usuarioDePrueba();
    const primero = await repositorio.crear(metodoDePrueba(usuarioId));
    assert.equal(primero.predeterminado, true);
    assert.equal(primero.estado, 'activo');
    assert.equal(primero.token, 'sim-visa-4242');

    const segundo = await repositorio.crear(metodoDePrueba(usuarioId, {
      marca: 'mastercard', ultimos4: '5555', referencia: 'sim-mastercard-5555',
    }));
    assert.equal(segundo.predeterminado, false);

    for (let indice = 3; indice <= MAXIMO_METODOS_PAGO; indice += 1) {
      const metodo = await repositorio.crear(metodoDePrueba(usuarioId, {
        alias: `Método ${indice}`,
      }));
      assert.equal(metodo.predeterminado, false, `método ${indice}`);
    }

    await assert.rejects(
      () => repositorio.crear(metodoDePrueba(usuarioId)),
      (error) => error.codigo === 'LIMITE_METODOS_ALCANZADO' && error.estadoHttp === 409,
    );

    const activos = await repositorio.listarActivosPorUsuario(usuarioId);
    assert.equal(activos.length, MAXIMO_METODOS_PAGO);
    assert.equal(activos.filter((metodo) => metodo.predeterminado).length, 1);
  });

test('el índice parcial rechaza un segundo predeterminado activo', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const usuarioId = await usuarioDePrueba();
  const primero = metodoDePrueba(usuarioId);
  const segundo = metodoDePrueba(usuarioId);

  await repositorio.crear(primero);
  // El repositorio no deja crear un segundo predeterminado: se fuerza por SQL directo para
  // comprobar que la base también lo impide, no sólo el caso de uso.
  const { rows: existentes } = await pool.query(
    'SELECT id FROM tarifas.metodos_pago WHERE usuario_id = $1',
    [usuarioId],
  );
  assert.equal(existentes.length, 1);

  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.metodos_pago
         (id, usuario_id, tipo, marca, ultimos4, token, alias, predeterminado, estado,
          creado_en, actualizado_en)
       VALUES ($1, $2, 'tarjeta_simulada', 'visa', '4242', 'sim-visa-4242', NULL, true,
               'activo', NOW(), NOW())`,
      [segundo.id, usuarioId],
    ),
    (error) => error.code === '23505',
  );

  const { rows } = await pool.query(
    `SELECT count(*)::integer AS predeterminados
       FROM tarifas.metodos_pago
      WHERE usuario_id = $1 AND predeterminado AND estado = 'activo'`,
    [usuarioId],
  );
  assert.equal(rows[0].predeterminados, 1);
});

test('dos cambios concurrentes de predeterminado dejan exactamente uno', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const usuarioId = await usuarioDePrueba();
  const primero = await repositorio.crear(metodoDePrueba(usuarioId));
  const segundo = await repositorio.crear(metodoDePrueba(usuarioId, {
    marca: 'mastercard', ultimos4: '5555', referencia: 'sim-mastercard-5555',
  }));

  // Se repite para ejercitar varios entrelazados reales del `FOR UPDATE`.
  for (let ronda = 0; ronda < 3; ronda += 1) {
    const objetivo = ronda % 2 === 0 ? segundo.id : primero.id;
    const otro = ronda % 2 === 0 ? primero.id : segundo.id;
    const ahora = new Date();

    const [marcado, marcadoOtro] = await Promise.all([
      repositorio.marcarPredeterminado({ usuarioId, metodoId: objetivo, ahora }),
      repositorio.marcarPredeterminado({ usuarioId, metodoId: otro, ahora }),
    ]);
    assert.ok(marcado, `ronda ${ronda}: el primer cambio debe resolverse`);
    assert.ok(marcadoOtro, `ronda ${ronda}: el segundo cambio debe resolverse`);

    const { rows } = await pool.query(
      `SELECT count(*)::integer AS predeterminados
         FROM tarifas.metodos_pago
        WHERE usuario_id = $1 AND predeterminado AND estado = 'activo'`,
      [usuarioId],
    );
    assert.equal(rows[0].predeterminados, 1, `ronda ${ronda}`);

    const activos = await repositorio.listarActivosPorUsuario(usuarioId);
    assert.equal(activos.filter((metodo) => metodo.predeterminado).length, 1);
  }
});

test('el borrado lógico conserva la fila y la quita del listado', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const usuarioId = await usuarioDePrueba();
  const metodo = await repositorio.crear(metodoDePrueba(usuarioId));
  assert.equal(metodo.predeterminado, true);

  const borrado = await repositorio.eliminar({ id: metodo.id, ahora: new Date() });
  assert.equal(borrado, true);
  assert.equal(
    await repositorio.eliminar({ id: metodo.id, ahora: new Date() }),
    false,
    'un segundo borrado no modifica nada',
  );

  const { rows } = await pool.query(
    `SELECT estado, predeterminado FROM tarifas.metodos_pago WHERE id = $1`,
    [metodo.id],
  );
  assert.equal(rows.length, 1, 'la fila se conserva para referencias históricas');
  assert.equal(rows[0].estado, 'eliminado');
  assert.equal(rows[0].predeterminado, false);

  const recuperado = await repositorio.buscarPorId(metodo.id);
  assert.ok(recuperado);
  assert.equal(recuperado.estado, 'eliminado');
  assert.deepEqual(await repositorio.listarActivosPorUsuario(usuarioId), []);

  // Con el método eliminado, el siguiente alta vuelve a ser la predeterminada.
  const nuevo = await repositorio.crear(metodoDePrueba(usuarioId));
  assert.equal(nuevo.predeterminado, true);
});

test('memoria y PostgreSQL publican la misma forma de método de pago', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const usuarioId = await usuarioDePrueba();
  const base = metodoDePrueba(usuarioId, {
    creadoEn: new Date('2026-11-21T12:00:00.000Z'),
  });
  // Mismo método lógico en ambos adaptadores para comparar la proyección pública.
  const creadoPg = await repositorio.crear(new MetodoPago({ ...base }));
  const creadoMemoria = await memoria.crear(new MetodoPago({ ...base }));
  assert.deepEqual(creadoMemoria.aPublico(), creadoPg.aPublico());
});
