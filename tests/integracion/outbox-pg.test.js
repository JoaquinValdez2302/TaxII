import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioOutboxPg } from '../../src/infra/mensajeria/repositorioOutboxPg.js';
import { crearRepositorioDespachoPg } from '../../src/infra/db/despacho/repositorioDespachoPg.js';
import { crearRepositorioOrdenesPg } from '../../src/infra/db/tarifas/repositorioOrdenesPg.js';
import { EventoDespacho } from '../../src/dominio/despacho/modelos.js';
import { OperacionPago } from '../../src/dominio/tarifas/modelos.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

/**
 * Garantías del outbox transaccional que sólo el motor puede dar (ADR 12, decisión 2):
 * el reclamo con `FOR UPDATE SKIP LOCKED`, la idempotencia del ciclo guardar-reclamar-marcar
 * y la escritura de la fila de outbox en la misma transacción que el hecho de negocio. Los
 * adaptadores en memoria no demuestran nada de esto.
 */

const DATABASE_URL = process.env.DATABASE_URL;

let pool;
let outboxDespacho;
let disponible = false;
const idsOutbox = new Set();
const idsSolicitudes = new Set();
const idsOrdenes = new Set();

async function limpiar() {
  if (!pool) return;

  if (idsOutbox.size > 0) {
    const ids = [...idsOutbox];
    await pool.query('DELETE FROM despacho.outbox_eventos WHERE id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    await pool.query('DELETE FROM tarifas.outbox_eventos WHERE id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    idsOutbox.clear();
  }
  if (idsOrdenes.size > 0) {
    const ids = [...idsOrdenes];
    await pool.query('DELETE FROM tarifas.operaciones WHERE orden_id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    await pool.query('DELETE FROM tarifas.ordenes WHERE id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    idsOrdenes.clear();
  }
  if (idsSolicitudes.size > 0) {
    const ids = [...idsSolicitudes];
    await pool.query('DELETE FROM despacho.eventos WHERE solicitud_id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    await pool.query('DELETE FROM despacho.solicitudes WHERE id = ANY($1::uuid[])', [ids])
      .catch(() => {});
    idsSolicitudes.clear();
  }
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    const entorno = validarEntorno({
      NODE_ENV: 'test',
      PERSISTENCIA: 'postgres',
      DATABASE_URL,
      JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
      // Sin usuarios ni logins: el limitador de tasa no participa.
      RATE_LIMIT_LOGIN_MAX: '100',
    });
    pool = crearPool(entorno);
    await aplicarMigraciones(pool, { registrar: () => {} });
    outboxDespacho = crearRepositorioOutboxPg(pool, { esquema: 'despacho' });

    // Las demás suites escriben filas de outbox con sus hooks y ningún relay las consume en
    // las pruebas. Este archivo reclama las tablas para sí, de modo que los lotes reclamados
    // acá contengan sólo las filas propias, sin importar el orden de ejecución.
    await pool.query('DELETE FROM despacho.outbox_eventos');
    await pool.query('DELETE FROM tarifas.outbox_eventos');

    disponible = true;
  } catch (error) {
    console.error(`Pruebas del outbox/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await limpiar();
  await pool.end();
});

test('guardar, reclamar y marcarPublicada cierran el ciclo de publicación', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const id = randomUUID();
  idsOutbox.add(id);
  const agregadoId = randomUUID();
  const creadoEn = new Date();
  await outboxDespacho.guardar({
    id,
    tipo: 'despacho.solicitud_creada',
    agregadoId,
    datos: { motivo: 'inmediata' },
    requestId: 'req-outbox-1',
    traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    creadoEn,
  });

  const reclamadas = await outboxDespacho.reclamarPendientes({ lote: 10, ahora: creadoEn });
  assert.equal(reclamadas.length, 1);
  assert.deepEqual(reclamadas[0], {
    eventoId: id,
    tipo: 'despacho.solicitud_creada',
    agregadoId,
    datos: { motivo: 'inmediata' },
    requestId: 'req-outbox-1',
    traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    creadoEn,
    intentos: 0,
  });

  const publicadoEn = new Date();
  await outboxDespacho.marcarPublicada({ eventoId: id, publicadoEn });

  const { rows } = await pool.query(
    'SELECT publicado_en, intentos FROM despacho.outbox_eventos WHERE id = $1',
    [id],
  );
  assert.equal(rows[0].publicado_en.getTime(), publicadoEn.getTime());
  assert.equal(rows[0].intentos, 0);

  const deNuevo = await outboxDespacho.reclamarPendientes({
    lote: 10,
    ahora: new Date(creadoEn.getTime() + 60_000),
  });
  assert.equal(deNuevo.length, 0);
});

test('dos reclamos concurrentes no toman la misma fila (FOR UPDATE SKIP LOCKED)', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const base = new Date();
  const ids = [];
  for (let indice = 0; indice < 50; indice += 1) {
    const id = randomUUID();
    ids.push(id);
    idsOutbox.add(id);
    await outboxDespacho.guardar({
      id,
      tipo: 'despacho.oferta_emitida',
      agregadoId: randomUUID(),
      datos: { indice },
      creadoEn: new Date(base.getTime() + indice),
    });
  }

  // Calentamiento del pool: `pg` crea los clientes de forma perezosa, y sin dos clientes
  // ociosos el segundo reclamo recién obtiene el suyo (una conexión nueva) después de que el
  // primero ya confirmó, con lo que la carrera no ocurre. Con dos clientes listos, ambos
  // `BEGIN`/`SELECT` salen juntos y `SKIP LOCKED` decide en el motor.
  await Promise.all([pool.query('SELECT 1'), pool.query('SELECT 1')]);

  // Los dos reclamos arrancan juntos: el segundo llega al motor mientras la transacción del
  // primero aún mantiene los bloqueos, y `SKIP LOCKED` reparte las filas sin duplicarlas.
  const ahora = new Date(base.getTime() + 1_000);
  const [primeras, segundas] = await Promise.all([
    outboxDespacho.reclamarPendientes({ lote: 100, ahora }),
    outboxDespacho.reclamarPendientes({ lote: 100, ahora }),
  ]);

  const reclamadas = [...primeras, ...segundas];
  const vistos = new Set(reclamadas.map((evento) => evento.eventoId));
  assert.equal(vistos.size, reclamadas.length, 'una fila se reclamó dos veces');
  assert.equal(vistos.size, 50, 'no se reclamaron las cincuenta filas');
  for (const id of ids) {
    assert.ok(vistos.has(id), `falta reclamar la fila ${id}`);
  }

  // Se marcan para que no interfieran con las pruebas siguientes.
  for (const evento of reclamadas) {
    await outboxDespacho.marcarPublicada({ eventoId: evento.eventoId, publicadoEn: new Date() });
  }
});

test('registrarFallo incrementa los intentos y reagenda el próximo intento', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const id = randomUUID();
  idsOutbox.add(id);
  const creadoEn = new Date();
  await outboxDespacho.guardar({
    id,
    tipo: 'despacho.busqueda_agotada',
    agregadoId: randomUUID(),
    datos: { motivo: 'sin_conductores' },
    creadoEn,
  });

  const futura = new Date(creadoEn.getTime() + 5_000);
  const [reclamada] = await outboxDespacho.reclamarPendientes({ lote: 10, ahora: creadoEn });
  assert.equal(reclamada.eventoId, id);

  await outboxDespacho.registrarFallo({
    eventoId: id,
    error: 'PUBLICACION_FALLIDA',
    proximoIntentoEn: futura,
  });

  const { rows } = await pool.query(
    'SELECT intentos, proximo_intento_en, error FROM despacho.outbox_eventos WHERE id = $1',
    [id],
  );
  assert.equal(rows[0].intentos, 1);
  assert.equal(rows[0].error, 'PUBLICACION_FALLIDA');
  assert.equal(rows[0].proximo_intento_en.getTime(), futura.getTime());

  // Antes del próximo intento no se reclama; al llegar la hora, sí, y con los intentos acumulados.
  const antes = await outboxDespacho.reclamarPendientes({
    lote: 10,
    ahora: new Date(futura.getTime() - 1),
  });
  assert.equal(antes.length, 0);

  const despues = await outboxDespacho.reclamarPendientes({ lote: 10, ahora: futura });
  assert.equal(despues.length, 1);
  assert.equal(despues[0].eventoId, id);
  assert.equal(despues[0].intentos, 1);

  await outboxDespacho.marcarPublicada({ eventoId: id, publicadoEn: new Date() });
});

test('la migración 023 crea las tablas de outbox con su índice parcial', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const { rows } = await pool.query(
    `SELECT to_regclass('despacho.outbox_eventos') AS despacho_outbox,
            to_regclass('tarifas.outbox_eventos') AS tarifas_outbox`,
  );
  assert.ok(rows[0].despacho_outbox, 'falta despacho.outbox_eventos');
  assert.ok(rows[0].tarifas_outbox, 'falta tarifas.outbox_eventos');

  const { rows: indices } = await pool.query(
    `SELECT indexname FROM pg_indexes
      WHERE indexname IN ('despacho_outbox_pendientes_idx', 'tarifas_outbox_pendientes_idx')`,
  );
  assert.equal(indices.length, 2, 'faltan los índices parciales de pendientes');
});

test('registrarEvento de despacho escribe la fila de outbox en la misma transacción', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const solicitudId = randomUUID();
  idsSolicitudes.add(solicitudId);
  const creadoEn = new Date();
  await pool.query(
    `INSERT INTO despacho.solicitudes
       (id, cliente_usuario_id, origen_latitud, origen_longitud, destino_latitud,
        destino_longitud, tipo_vehiculo, plazas, accesible, estado, distancia_estimada_m,
        duracion_estimada_s, busca_hasta, creado_en, actualizado_en)
     VALUES ($1, $2, -34.6037, -58.3816, -34.5889, -58.3930, 'auto', 1, false, 'buscando',
             1500, 300, $3, $4, $4)`,
    [solicitudId, randomUUID(), new Date(creadoEn.getTime() + 600_000), creadoEn],
  );

  const repositorio = crearRepositorioDespachoPg(pool);
  const guardado = await repositorio.registrarEvento(new EventoDespacho({
    id: randomUUID(),
    solicitudId,
    tipo: 'solicitud_creada',
    actorUsuarioId: null,
    datos: { motivo: 'inmediata' },
    creadoEn,
  }));
  assert.equal(guardado.solicitudId, solicitudId);

  const { rows } = await pool.query(
    `SELECT id, tipo, agregado_id, datos, request_id, traceparent, creado_en, publicado_en
       FROM despacho.outbox_eventos WHERE agregado_id = $1`,
    [solicitudId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tipo, 'despacho.solicitud_creada');
  assert.deepEqual(rows[0].datos, { motivo: 'inmediata' });
  assert.equal(rows[0].request_id, null);
  assert.equal(rows[0].traceparent, null);
  assert.equal(rows[0].creado_en.getTime(), creadoEn.getTime());
  assert.equal(rows[0].publicado_en, null);
  idsOutbox.add(rows[0].id);
});

test('registrarOperacion de tarifas escribe la fila de outbox y no la repite el replay', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const ordenId = randomUUID();
  idsOrdenes.add(ordenId);
  const creadoEn = new Date();
  await pool.query(
    `INSERT INTO tarifas.ordenes
       (id, usuario_id, viaje_id, tipo, estado, importe_centavos, moneda,
        reintegrado_centavos, regla_reparto, creado_en, actualizado_en)
     VALUES ($1, $2, $3, 'viaje', 'pendiente', 80000, 'ARS', 0, 'partes_iguales', $4, $4)`,
    [ordenId, randomUUID(), randomUUID(), creadoEn],
  );

  const operacionId = randomUUID();
  const operacion = new OperacionPago({
    id: operacionId,
    ordenId,
    tipo: 'autorizacion',
    estado: 'aprobada',
    importeCentavos: 80_000,
    moneda: 'ARS',
    referencia: 'ref-prueba-outbox',
    datos: { proveedor: 'simulado' },
    ocurridoEn: creadoEn,
    actorUsuarioId: null,
  });

  const repositorio = crearRepositorioOrdenesPg(pool);
  const guardada = await repositorio.registrarOperacion(operacion);
  assert.equal(guardada.id, operacionId);

  const { rows } = await pool.query(
    `SELECT id, tipo, agregado_id, datos FROM tarifas.outbox_eventos WHERE agregado_id = $1`,
    [ordenId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tipo, 'tarifas.autorizacion');
  // La vista pública de la operación: importes decimales, sin metadatos internos.
  assert.deepEqual(rows[0].datos, {
    id: operacionId,
    ordenId,
    tipo: 'autorizacion',
    estado: 'aprobada',
    importe: 800,
    moneda: 'ARS',
    referencia: 'ref-prueba-outbox',
    ocurridoEn: creadoEn.toISOString(),
  });
  idsOutbox.add(rows[0].id);

  // El replay idempotente de la misma `(orden, tipo, referencia)` no encola otra fila.
  const repetida = await repositorio.registrarOperacion(operacion);
  assert.equal(repetida.id, operacionId);
  const { rows: deNuevo } = await pool.query(
    'SELECT count(*)::integer AS total FROM tarifas.outbox_eventos WHERE agregado_id = $1',
    [ordenId],
  );
  assert.equal(deNuevo[0].total, 1);
});
