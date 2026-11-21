import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioOrdenesPg } from '../../src/infra/db/tarifas/repositorioOrdenesPg.js';
import { crearRepositorioTarifasPg } from '../../src/infra/db/tarifas/repositorioTarifasPg.js';
import { crearRepositorioMetodosPagoPg } from '../../src/infra/db/tarifas/repositorioMetodosPagoPg.js';
import { crearServicioTarifas } from '../../src/dominio/tarifas/servicio.js';
import { OrdenCobro } from '../../src/dominio/tarifas/modelos.js';
import { crearPasarelaPagosSimulada } from '../../src/infra/tarifas/pasarelaPagosSimulada.js';
import { crearTokenizadorSimulado } from '../../src/infra/tarifas/tokenizadorSimulado.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-ref-';

let pool;
let repositorioOrdenes;
let servicio;
let disponible = false;
const usuariosCreados = new Set();

async function usuarioDePrueba(rol = 'pasajero') {
  const id = randomUUID();
  usuariosCreados.add(id);
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, 'Usuario M7 reintegros', $3, 'hash-solo-de-prueba', 'activo', NOW(), NOW())`,
    [id, `${PREFIJO}${randomUUID()}@test.local`, rol],
  );
  return id;
}

function ordenDePrueba({
  viajeId, usuarioId, conductorUsuarioId = null, id = randomUUID(), importeCentavos = 100_000,
  tipo = 'viaje', estado = 'pendiente', reintegradoCentavos = 0,
}) {
  const instante = new Date();
  const capturada = estado === 'capturada' || estado.startsWith('reintegrada');
  const comisionCentavos = capturada ? Math.round(importeCentavos * 0.2) : null;
  return new OrdenCobro({
    id,
    usuarioId,
    conductorUsuarioId,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo,
    estado,
    importeCentavos,
    moneda: 'ARS',
    comisionCentavos,
    netoCentavos: capturada ? importeCentavos - comisionCentavos : null,
    reintegradoCentavos,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1, motivo: 'Prueba de reintegros' },
    motivoEstado: null,
    creadoEn: instante,
    actualizadoEn: instante,
    capturadoEn: capturada ? instante : null,
  });
}

function referenciaDeReintegro() {
  return `sim-ref-${randomUUID()}`;
}

async function limpiar() {
  if (!pool) return;
  const ids = [...usuariosCreados];
  if (ids.length === 0) return;
  await pool.query(
    `DELETE FROM tarifas.operaciones
      WHERE orden_id IN (
        SELECT id FROM tarifas.ordenes
         WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])
      )`,
    [ids],
  ).catch(() => {});
  await pool.query(
    `DELETE FROM tarifas.ordenes
      WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])`,
    [ids],
  ).catch(() => {});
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

before(async () => {
  if (!DATABASE_URL) return;
  try {
    pool = crearPool({ DATABASE_URL });
    await aplicarMigraciones(pool, { registrar: () => {} });
    repositorioOrdenes = crearRepositorioOrdenesPg(pool);
    servicio = crearServicioTarifas({
      repositorio: crearRepositorioTarifasPg(pool),
      repositorioMetodosPago: crearRepositorioMetodosPagoPg(pool),
      repositorioOrdenes,
      tokenizador: crearTokenizadorSimulado(),
      pasarelaPagos: crearPasarelaPagosSimulada(),
      servicioMapas: null,
      reloj: { ahora: () => new Date() },
      cotizacionTtlMs: 600_000,
    });
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M7 reintegros/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await limpiar();
  await pool.end();
});

test('la migración 021 acepta cancelaciones y conserva la unicidad por viaje y tipo',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const { rows } = await pool.query(
      `SELECT pg_get_constraintdef(oid) AS definicion
         FROM pg_constraint
        WHERE conrelid = 'tarifas.ordenes'::regclass
          AND conname = 'tarifas_ordenes_tipo_check'`,
    );
    assert.ok(rows[0], 'falta la restricción nombrada por la migración 021');
    assert.match(rows[0].definicion, /cancelacion/);
    const indice = await pool.query(
      "SELECT to_regclass('tarifas.tarifas_ordenes_tipo_idx') AS indice",
    );
    assert.ok(indice.rows[0].indice, 'falta el índice por tipo de la migración 021');

    const usuarioId = await usuarioDePrueba();
    const viajeId = randomUUID();
    const deViaje = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
      viajeId, usuarioId, tipo: 'viaje',
    }));
    const cancelacion = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
      viajeId, usuarioId, tipo: 'cancelacion',
    }));

    // Mismo viaje y mismo pagador: conviven porque el tipo forma parte de la clave.
    assert.notEqual(cancelacion.id, deViaje.id);
    assert.equal(cancelacion.tipo, 'cancelacion');
    assert.equal(cancelacion.conductorUsuarioId, null);

    // Repetir el cargo de cancelación devuelve la fila existente, no crea otra.
    const repetida = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
      viajeId, usuarioId, tipo: 'cancelacion',
    }));
    assert.equal(repetida.id, cancelacion.id);

    // El índice único parcial rechaza un segundo cargo de cancelación del mismo viaje/pagador.
    await assert.rejects(
      () => pool.query(
        `INSERT INTO tarifas.ordenes
           (id, usuario_id, viaje_id, tipo, estado, importe_centavos, moneda, regla_reparto,
            creado_en, actualizado_en)
         VALUES ($1, $2, $3, 'cancelacion', 'pendiente', 100, 'ARS', 'partes_iguales',
                 NOW(), NOW())`,
        [randomUUID(), usuarioId, viajeId],
      ),
      (error) => error.code === '23505',
    );

    // El CHECK ampliado sigue rechazando un tipo desconocido.
    await assert.rejects(
      () => pool.query(
        `INSERT INTO tarifas.ordenes
           (id, usuario_id, viaje_id, tipo, estado, importe_centavos, moneda, regla_reparto,
            creado_en, actualizado_en)
         VALUES ($1, $2, $3, 'reembolso', 'pendiente', 100, 'ARS', 'partes_iguales',
                 NOW(), NOW())`,
        [randomUUID(), usuarioId, randomUUID()],
      ),
      (error) => error.code === '23514',
    );
  });

test('dos reintegros concurrentes nunca superan el importe capturado', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const usuarioId = await usuarioDePrueba();
  const operadorId = await usuarioDePrueba('operador');
  const viajeId = randomUUID();
  const orden = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
    viajeId, usuarioId, estado: 'capturada', importeCentavos: 100_000,
  }));

  // Cada reintegro pide el 60 %: por separado entra, juntos superan lo capturado.
  const resultados = await Promise.all([
    repositorioOrdenes.reintegrar({
      ordenId: orden.id,
      importeCentavos: 60_000,
      motivo: 'Reintegro concurrente uno.',
      actorUsuarioId: operadorId,
      referencia: referenciaDeReintegro(),
      ahora: new Date(),
    }),
    repositorioOrdenes.reintegrar({
      ordenId: orden.id,
      importeCentavos: 60_000,
      motivo: 'Reintegro concurrente dos.',
      actorUsuarioId: operadorId,
      referencia: referenciaDeReintegro(),
      ahora: new Date(),
    }),
  ]);

  const exitosos = resultados.filter(Boolean);
  assert.equal(exitosos.length, 1, 'el bloqueo de la fila debe dejar pasar un solo reintegro');

  const final = await repositorioOrdenes.buscar(orden.id);
  assert.equal(final.reintegradoCentavos, 60_000);
  assert.ok(final.reintegradoCentavos <= final.importeCentavos);
  assert.equal(final.estado, 'reintegrada_parcial');

  // El ledger tiene un único reintegro, con su referencia, motivo y actor internos.
  const operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  const reintegros = operaciones.filter((operacion) => operacion.tipo === 'reintegro');
  assert.equal(reintegros.length, 1);
  assert.equal(reintegros[0].estado, 'reintegrada');
  assert.equal(reintegros[0].importeCentavos, 60_000);
  assert.equal(reintegros[0].actorUsuarioId, operadorId);
  assert.equal(reintegros[0].datos.motivo, exitosos[0].operacion.datos.motivo);
  assert.match(reintegros[0].referencia, /^sim-ref-/);
  assert.equal(reintegros[0].id, exitosos[0].operacion.id);

  // El saldo restante se puede devolver y deja la orden reintegrada por completo.
  const resto = await repositorioOrdenes.reintegrar({
    ordenId: orden.id,
    importeCentavos: 40_000,
    motivo: 'Devolución del saldo restante.',
    actorUsuarioId: operadorId,
    referencia: referenciaDeReintegro(),
    ahora: new Date(),
  });
  assert.ok(resto);
  assert.equal(resto.orden.estado, 'reintegrada_total');
  assert.equal(resto.orden.reintegradoCentavos, resto.orden.importeCentavos);

  // Sin saldo, el repositorio no escribe nada más.
  const ultimo = await repositorioOrdenes.reintegrar({
    ordenId: orden.id,
    importeCentavos: 1,
    motivo: 'Intento posterior al reintegro total.',
    actorUsuarioId: operadorId,
    referencia: referenciaDeReintegro(),
    ahora: new Date(),
  });
  assert.equal(ultimo, null);
  assert.equal(
    (await repositorioOrdenes.listarOperaciones(orden.id))
      .filter((operacion) => operacion.tipo === 'reintegro').length,
    2,
  );
});

test('el cargo de cancelación se captura y se reintegra por el servicio', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const clienteId = await usuarioDePrueba();
  const operadorId = await usuarioDePrueba('operador');
  await servicio.registrarMetodoPago({
    actor: { id: clienteId, rol: 'pasajero' },
    datos: { token: 'tok_visa_4242' },
  });

  const viaje = {
    id: randomUUID(),
    clienteUsuarioId: clienteId,
    conductorUsuarioId: null,
    estimacion: { distanciaMetros: 2_100, duracionSegundos: 600 },
  };
  const cargo = await servicio.registrarCargoCancelacion({
    viaje,
    motivo: 'Cancelación fuera de la ventana de gracia.',
  });
  assert.equal(cargo.estado, 'capturada');
  assert.equal(cargo.origen, 'tarifas');

  const guardada = await repositorioOrdenes.buscar(cargo.ordenId);
  assert.equal(guardada.tipo, 'cancelacion');
  assert.equal(guardada.usuarioId, clienteId);
  assert.equal(guardada.conductorUsuarioId, null);
  assert.ok(guardada.comisionCentavos + guardada.netoCentavos === guardada.importeCentavos);

  const reintegro = await servicio.reintegrarOrden({
    actor: { id: operadorId, rol: 'operador' },
    ordenId: cargo.ordenId,
    importe: cargo.importe,
    motivo: 'Se devuelve el cargo completo por decisión de operación.',
  });
  assert.equal(reintegro.orden.id, cargo.ordenId);
  assert.equal(reintegro.orden.estado, 'reintegrada_total');
  assert.equal(reintegro.orden.reintegrado, cargo.importe);
  assert.equal(reintegro.operacion.tipo, 'reintegro');
  assert.equal(reintegro.operacion.estado, 'reintegrada');

  const operaciones = await repositorioOrdenes.listarOperaciones(cargo.ordenId);
  assert.deepEqual(
    operaciones.map((operacion) => operacion.tipo).sort(),
    ['autorizacion', 'captura', 'reintegro'],
  );
  assert.equal(
    operaciones.find((operacion) => operacion.tipo === 'reintegro').datos.motivo,
    'Se devuelve el cargo completo por decisión de operación.',
  );
});
