import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioOrdenesPg } from '../../src/infra/db/tarifas/repositorioOrdenesPg.js';
import { OrdenCobro } from '../../src/dominio/tarifas/modelos.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-admin-';
const USUARIO_UNO = randomUUID();
const USUARIO_DOS = randomUUID();
const VIAJE_UNO = randomUUID();
const VIAJE_DOS = randomUUID();
const VIAJE_TRES = randomUUID();

let pool;
let repositorioOrdenes;
let disponible = false;

function ordenDePrueba({
  usuarioId,
  viajeId,
  tipo = 'viaje',
  estado = 'capturada',
  creadoEn,
}) {
  const capturada = estado === 'capturada' || estado.startsWith('reintegrada');
  const comisionCentavos = capturada ? 20_000 : null;
  return new OrdenCobro({
    id: randomUUID(),
    usuarioId,
    conductorUsuarioId: tipo === 'cancelacion' ? null : randomUUID(),
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo,
    estado,
    importeCentavos: 100_000,
    moneda: 'ARS',
    comisionCentavos,
    netoCentavos: capturada ? 80_000 : null,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1 },
    motivoEstado: estado === 'pendiente' ? 'SIN_METODO_PAGO' : null,
    creadoEn,
    actualizadoEn: creadoEn,
    capturadoEn: capturada ? creadoEn : null,
  });
}

async function crearUsuario(rol = 'pasajero') {
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, 'Usuario M7 administración', $3, 'hash-solo-de-prueba', 'activo',
             NOW(), NOW())`,
    [USUARIO_UNO, `${PREFIJO}${randomUUID()}@test.local`, rol],
  );
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    pool = crearPool({ DATABASE_URL });
    await aplicarMigraciones(pool, { registrar: () => {} });
    repositorioOrdenes = crearRepositorioOrdenesPg(pool);
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M7 administración/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  const ids = [USUARIO_UNO, USUARIO_DOS];
  await pool.query(
    `DELETE FROM tarifas.operaciones
      WHERE orden_id IN (
        SELECT id FROM tarifas.ordenes WHERE usuario_id = ANY($1::uuid[])
      )`,
    [ids],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM tarifas.ordenes WHERE usuario_id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM identidad.usuarios WHERE id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  await pool.end();
});

test('M7 PostgreSQL: listarAdministracion filtra, ordena y cuenta en SQL', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  // Un usuario sin órdenes de otros tests, para que los filtros sean deterministas.
  await crearUsuario();
  const vieja = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
    usuarioId: USUARIO_UNO,
    viajeId: VIAJE_UNO,
    tipo: 'viaje',
    creadoEn: new Date('2026-11-20T10:00:00.000Z'),
  }));
  const cancelacion = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
    usuarioId: USUARIO_UNO,
    viajeId: VIAJE_DOS,
    tipo: 'cancelacion',
    creadoEn: new Date('2026-11-21T10:00:00.000Z'),
  }));
  const pendiente = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
    usuarioId: USUARIO_UNO,
    viajeId: VIAJE_TRES,
    tipo: 'viaje',
    estado: 'pendiente',
    creadoEn: new Date('2026-11-21T23:30:00.000Z'),
  }));

  const todas = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    limite: 20,
    desplazamiento: 0,
  });
  assert.equal(todas.total, 3);
  assert.deepEqual(
    todas.ordenes.map((orden) => orden.id),
    [pendiente.id, cancelacion.id, vieja.id],
  );
  assert.equal(todas.ordenes[1].conductorUsuarioId, null);

  const capturadas = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    estado: 'capturada',
    limite: 20,
    desplazamiento: 0,
  });
  assert.equal(capturadas.total, 2);
  assert.deepEqual(
    capturadas.ordenes.map((orden) => orden.id),
    [cancelacion.id, vieja.id],
  );

  const soloCancelaciones = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    tipo: 'cancelacion',
    limite: 20,
    desplazamiento: 0,
  });
  assert.equal(soloCancelaciones.total, 1);
  assert.deepEqual(
    soloCancelaciones.ordenes.map((orden) => orden.id),
    [cancelacion.id],
  );

  const delViaje = await repositorioOrdenes.listarAdministracion({
    viajeId: VIAJE_UNO,
    limite: 20,
    desplazamiento: 0,
  });
  assert.equal(delViaje.total, 1);
  assert.equal(delViaje.ordenes[0].id, vieja.id);

  // `desde` y `hasta` son días inclusivos en UTC: el 21 incluye 10:00 y 23:30.
  const dia21 = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    desde: '2026-11-21',
    hasta: '2026-11-21',
    limite: 20,
    desplazamiento: 0,
  });
  assert.equal(dia21.total, 2);
  assert.deepEqual(
    dia21.ordenes.map((orden) => orden.id),
    [pendiente.id, cancelacion.id],
  );

  const desde22 = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    desde: '2026-11-22',
    limite: 20,
    desplazamiento: 0,
  });
  assert.deepEqual(desde22, { ordenes: [], total: 0 });

  const primera = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    limite: 2,
    desplazamiento: 0,
  });
  assert.equal(primera.total, 3);
  assert.deepEqual(
    primera.ordenes.map((orden) => orden.id),
    [pendiente.id, cancelacion.id],
  );

  const segunda = await repositorioOrdenes.listarAdministracion({
    usuarioId: USUARIO_UNO,
    limite: 2,
    desplazamiento: 2,
  });
  assert.equal(segunda.total, 3);
  assert.deepEqual(segunda.ordenes.map((orden) => orden.id), [vieja.id]);

  // Un usuario sin órdenes devuelve página vacía y total cero, no `null`.
  assert.deepEqual(
    await repositorioOrdenes.listarAdministracion({
      usuarioId: USUARIO_DOS,
      limite: 20,
      desplazamiento: 0,
    }),
    { ordenes: [], total: 0 },
  );
});
