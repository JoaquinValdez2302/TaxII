import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioOrdenesPg } from '../../src/infra/db/tarifas/repositorioOrdenesPg.js';
import { crearRepositorioTarifasPg } from '../../src/infra/db/tarifas/repositorioTarifasPg.js';
import { crearRepositorioMetodosPagoPg } from '../../src/infra/db/tarifas/repositorioMetodosPagoPg.js';
import { crearServicioTarifas } from '../../src/dominio/tarifas/servicio.js';
import { OperacionPago, OrdenCobro } from '../../src/dominio/tarifas/modelos.js';
import { crearPasarelaPagosSimulada } from '../../src/infra/tarifas/pasarelaPagosSimulada.js';
import { crearTokenizadorSimulado } from '../../src/infra/tarifas/tokenizadorSimulado.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-ord-';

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
     VALUES ($1, $2, 'Usuario M7 órdenes', $3, 'hash-solo-de-prueba', 'activo', NOW(), NOW())`,
    [id, `${PREFIJO}${randomUUID()}@test.local`, rol],
  );
  return id;
}

function ordenDePrueba({
  viajeId, usuarioId, conductorUsuarioId, id = randomUUID(), importeCentavos = 80_000,
}) {
  const instante = new Date();
  return new OrdenCobro({
    id,
    usuarioId,
    conductorUsuarioId,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo: 'viaje',
    estado: 'pendiente',
    importeCentavos,
    moneda: 'ARS',
    comisionCentavos: null,
    netoCentavos: null,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1, desglose: { totalCentavos: importeCentavos } },
    motivoEstado: null,
    creadoEn: instante,
    actualizadoEn: instante,
    capturadoEn: null,
  });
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
    console.error(`Pruebas M7 órdenes/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await limpiar();
  await pool.end();
});

test('la migración 020 crea órdenes y operaciones con llaves e índices', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const { rows } = await pool.query(
    `SELECT to_regclass('tarifas.ordenes') AS ordenes,
            to_regclass('tarifas.operaciones') AS operaciones`,
  );
  assert.ok(rows[0].ordenes, 'falta tarifas.ordenes');
  assert.ok(rows[0].operaciones, 'falta tarifas.operaciones');

  const usuarioId = await usuarioDePrueba();
  const viajeId = randomUUID();
  const creada = await repositorioOrdenes.crearSiFalta(ordenDePrueba({ viajeId, usuarioId }));
  assert.equal(creada.estado, 'pendiente');

  // La clave de negocio es idempotente y el índice parcial rechaza un duplicado directo.
  const repetida = await repositorioOrdenes.crearSiFalta(ordenDePrueba({ viajeId, usuarioId }));
  assert.equal(repetida.id, creada.id);

  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.ordenes
         (id, usuario_id, viaje_id, tipo, estado, importe_centavos, moneda, regla_reparto,
          creado_en, actualizado_en)
       VALUES ($1, $2, $3, 'viaje', 'pendiente', 100, 'ARS', 'partes_iguales', NOW(), NOW())`,
      [randomUUID(), usuarioId, viajeId],
    ),
    (error) => error.code === '23505',
  );

  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.ordenes
         (id, usuario_id, viaje_id, tipo, estado, importe_centavos, moneda, regla_reparto,
          creado_en, actualizado_en)
       VALUES ($1, $2, $3, 'viaje', 'inventado', 100, 'ARS', 'partes_iguales', NOW(), NOW())`,
      [randomUUID(), usuarioId, randomUUID()],
    ),
    (error) => error.code === '23514',
  );
});

test('el historial es idempotente y la actualización condicional no pisa una captura',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const usuarioId = await usuarioDePrueba();
    const conductorId = await usuarioDePrueba('chofer');
    const viajeId = randomUUID();
    const orden = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
      viajeId, usuarioId, conductorUsuarioId: conductorId,
    }));

    const rechazo = new OperacionPago({
      id: randomUUID(),
      ordenId: orden.id,
      tipo: 'rechazo',
      estado: 'rechazada',
      importeCentavos: orden.importeCentavos,
      moneda: orden.moneda,
      referencia: `sim-rechazo-${orden.id}`,
      datos: { motivo: 'FONDOS_INSUFICIENTES' },
      ocurridoEn: new Date(),
      actorUsuarioId: usuarioId,
    });
    const primerRechazo = await repositorioOrdenes.registrarOperacion(rechazo);
    const segundoRechazo = await repositorioOrdenes.registrarOperacion(rechazo);
    assert.equal(segundoRechazo.id, primerRechazo.id);
    assert.equal(segundoRechazo.datos.motivo, 'FONDOS_INSUFICIENTES');

    let operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
    assert.equal(operaciones.length, 1);

    const instante = new Date();
    const capturada = await repositorioOrdenes.actualizar(new OrdenCobro({
      ...orden,
      estado: 'capturada',
      comisionCentavos: 16_000,
      netoCentavos: 64_000,
      motivoEstado: null,
      capturadoEn: instante,
      actualizadoEn: instante,
    }), {
      desdeEstado: 'pendiente',
      operaciones: [new OperacionPago({
        id: randomUUID(),
        ordenId: orden.id,
        tipo: 'captura',
        estado: 'capturada',
        importeCentavos: orden.importeCentavos,
        moneda: orden.moneda,
        referencia: `sim-cap-${orden.id}`,
        datos: {},
        ocurridoEn: instante,
        actorUsuarioId: usuarioId,
      })],
    });
    assert.equal(capturada.estado, 'capturada');
    assert.equal(capturada.comisionCentavos + capturada.netoCentavos,
      capturada.importeCentavos);

    const segundaActualizacion = await repositorioOrdenes.actualizar(new OrdenCobro({
      ...orden,
      estado: 'cancelada',
      actualizadoEn: new Date(),
    }), { desdeEstado: 'pendiente' });
    assert.equal(segundaActualizacion, null);

    const final = await repositorioOrdenes.buscar(orden.id);
    assert.equal(final.estado, 'capturada');
    operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
    assert.deepEqual(
      operaciones.map((operacion) => operacion.tipo).sort(),
      ['captura', 'rechazo'],
    );
    assert.equal(
      operaciones.find((operacion) => operacion.tipo === 'captura').referencia,
      `sim-cap-${orden.id}`,
    );
  });

test('la finalización concurrente deja una sola orden por pagador', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const viaje = {
    id: randomUUID(),
    clienteUsuarioId: cliente,
    conductorUsuarioId: conductor,
    recorrido: { distanciaMetros: 0, duracionSegundos: 0 },
  };

  const [primera, segunda] = await Promise.all([
    servicio.registrarTarifaFinal({ viaje, pasajeros: [cliente] }),
    servicio.registrarTarifaFinal({ viaje, pasajeros: [cliente] }),
  ]);

  assert.equal(primera.ordenes.length, 1);
  assert.equal(segunda.ordenes.length, 1);
  assert.equal(segunda.ordenes[0].id, primera.ordenes[0].id);

  const guardadas = await repositorioOrdenes.listarPorViaje({ viajeId: viaje.id });
  assert.equal(guardadas.length, 1);
  assert.equal(guardadas[0].usuarioId, cliente);
  assert.equal(guardadas[0].importeCentavos, 80_000);
  assert.equal(guardadas[0].detalle.versionParametros, 1);
});

test('dos pagos concurrentes de la misma orden capturan una sola vez', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const { metodo } = await servicio.registrarMetodoPago({
    actor: { id: cliente, rol: 'pasajero' },
    datos: { token: 'tok_visa_4242' },
  });
  const viajeId = randomUUID();
  const orden = await repositorioOrdenes.crearSiFalta(ordenDePrueba({
    viajeId, usuarioId: cliente, conductorUsuarioId: conductor,
  }));

  const resultados = await Promise.allSettled([
    servicio.pagarOrden({
      actor: { id: cliente, rol: 'pasajero' },
      ordenId: orden.id,
      metodoPagoId: metodo.id,
    }),
    servicio.pagarOrden({
      actor: { id: cliente, rol: 'pasajero' },
      ordenId: orden.id,
      metodoPagoId: metodo.id,
    }),
  ]);
  for (const resultado of resultados) {
    assert.equal(resultado.status, 'fulfilled', resultado.reason?.message);
    assert.equal(resultado.value.orden.estado, 'capturada');
  }

  const final = await repositorioOrdenes.buscar(orden.id);
  assert.equal(final.estado, 'capturada');
  assert.equal(final.metodoPagoId, metodo.id);
  assert.equal(final.comisionCentavos + final.netoCentavos, final.importeCentavos);
  const { parametros } = await servicio.obtenerParametros();
  const comisionEsperada = Math.round(final.importeCentavos * parametros.comisionPct / 100);
  assert.equal(final.comisionCentavos, comisionEsperada);
  assert.equal(final.netoCentavos, final.importeCentavos - comisionEsperada);

  const operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
  assert.equal(operaciones.filter((operacion) => operacion.tipo === 'captura').length, 1);
  assert.equal(
    operaciones.filter((operacion) => operacion.tipo === 'autorizacion').length,
    1,
  );
  assert.equal(
    operaciones.find((operacion) => operacion.tipo === 'captura').referencia,
    `sim-cap-${orden.id}`,
  );
});
