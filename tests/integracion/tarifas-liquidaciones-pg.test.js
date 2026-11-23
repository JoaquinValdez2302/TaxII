import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioOrdenesPg } from '../../src/infra/db/tarifas/repositorioOrdenesPg.js';
import { crearRepositorioLiquidacionesPg } from '../../src/infra/db/tarifas/repositorioLiquidacionesPg.js';
import { crearRepositorioTarifasPg } from '../../src/infra/db/tarifas/repositorioTarifasPg.js';
import { crearServicioTarifas } from '../../src/dominio/tarifas/servicio.js';
import {
  ESTADO_LIQUIDACION_PENDIENTE, LineaLiquidacion, Liquidacion, OrdenCobro,
} from '../../src/dominio/tarifas/modelos.js';
import { netoLiquidadoCentavos } from '../../src/dominio/tarifas/valores.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-liq-';

let pool;
let repositorioOrdenes;
let repositorioLiquidaciones;
let servicio;
let disponible = false;
const usuariosCreados = new Set();

async function usuarioDePrueba(rol = 'pasajero') {
  const id = randomUUID();
  usuariosCreados.add(id);
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, 'Usuario M7 liquidaciones', $3, 'hash-solo-de-prueba', 'activo', NOW(), NOW())`,
    [id, `${PREFIJO}${randomUUID()}@test.local`, rol],
  );
  return id;
}

/**
 * Orden de prueba insertada por el repositorio real. Por omisión es una captura del día en
 * curso con 20 % de comisión, que cae dentro del período UTC que calcula la prueba.
 */
async function ordenDePrueba({
  conductorUsuarioId,
  usuarioId,
  estado = 'capturada',
  importeCentavos = 100_000,
  reintegradoCentavos = 0,
  moneda = 'ARS',
  tipo = 'viaje',
  capturadoEn = null,
} = {}) {
  const capturada = ['capturada', 'reintegrada_parcial', 'reintegrada_total'].includes(estado);
  const comisionCentavos = capturada ? Math.round(importeCentavos * 0.2) : null;
  const instante = new Date();
  const captura = capturada ? (capturadoEn ?? instante) : null;
  const creado = captura ? new Date(Math.min(captura.getTime(), instante.getTime())) : instante;

  return repositorioOrdenes.crearSiFalta(new OrdenCobro({
    id: randomUUID(),
    usuarioId,
    conductorUsuarioId,
    viajeId: randomUUID(),
    reservaId: null,
    cotizacionId: null,
    tipo,
    estado,
    importeCentavos,
    moneda,
    comisionCentavos,
    netoCentavos: capturada ? importeCentavos - comisionCentavos : null,
    reintegradoCentavos,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1 },
    motivoEstado: null,
    creadoEn: creado,
    actualizadoEn: creado,
    capturadoEn: captura,
  }));
}

function diaUtc(valor = new Date()) {
  return valor.toISOString().slice(0, 10);
}

function codigoEsperado(codigo, estadoHttp = 409) {
  return (error) => error.codigo === codigo && error.estadoHttp === estadoHttp;
}

/** Liquidación y líneas calculadas como las calcula el dominio, para llamar al adaptador. */
async function liquidacionDirecta({
  conductorUsuarioId, actorUsuarioId, desde, hasta,
}) {
  const ordenes = await repositorioLiquidaciones.listarLiquidables({
    conductorUsuarioId,
    desde,
    hasta,
  });
  const id = randomUUID();
  const instante = new Date();
  const lineas = ordenes.map((orden) => {
    const reintegrado = orden.reintegradoCentavos ?? 0;
    const brutoCentavos = orden.importeCentavos - reintegrado;
    const netoCentavos = netoLiquidadoCentavos({
      importeCentavos: orden.importeCentavos,
      netoCentavos: orden.netoCentavos,
      reintegradoCentavos: reintegrado,
    });
    return new LineaLiquidacion({
      id: randomUUID(),
      liquidacionId: id,
      ordenId: orden.id,
      viajeId: orden.viajeId,
      importeCentavos: brutoCentavos,
      comisionCentavos: brutoCentavos - netoCentavos,
      netoCentavos,
      moneda: orden.moneda,
      capturadoEn: orden.capturadoEn,
      creadoEn: instante,
      reintegradoCentavos: reintegrado,
    });
  });

  const liquidacion = new Liquidacion({
    id,
    conductorUsuarioId,
    desde,
    hasta,
    estado: ESTADO_LIQUIDACION_PENDIENTE,
    moneda: lineas[0]?.moneda ?? 'ARS',
    totalBrutoCentavos: lineas.reduce((total, linea) => total + linea.importeCentavos, 0),
    comisionCentavos: lineas.reduce((total, linea) => total + linea.comisionCentavos, 0),
    totalNetoCentavos: lineas.reduce((total, linea) => total + linea.netoCentavos, 0),
    cantidadOrdenes: lineas.length,
    referencia: null,
    creadoPor: actorUsuarioId,
    creadoEn: instante,
    actualizadoEn: instante,
    liquidadaEn: null,
    liquidadaPor: null,
  });

  return { liquidacion, lineas };
}

async function contarLiquidaciones(conductorUsuarioId) {
  const { rows } = await pool.query(
    `SELECT count(*)::integer AS total FROM tarifas.liquidaciones
      WHERE conductor_usuario_id = $1`,
    [conductorUsuarioId],
  );
  return rows[0].total;
}

async function limpiar() {
  if (!pool) return;
  const ids = [...usuariosCreados];
  if (ids.length === 0) return;

  const ordenesDeUsuarios = `SELECT id FROM tarifas.ordenes
     WHERE usuario_id = ANY($1::uuid[]) OR conductor_usuario_id = ANY($1::uuid[])`;
  await pool.query(
    `DELETE FROM tarifas.liquidacion_ordenes
      WHERE orden_id IN (${ordenesDeUsuarios})
         OR liquidacion_id IN (
           SELECT id FROM tarifas.liquidaciones WHERE conductor_usuario_id = ANY($1::uuid[])
         )`,
    [ids],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM tarifas.liquidaciones WHERE conductor_usuario_id = ANY($1::uuid[])',
    [ids],
  ).catch(() => {});
  await pool.query(
    `DELETE FROM tarifas.operaciones WHERE orden_id IN (${ordenesDeUsuarios})`,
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
    repositorioLiquidaciones = crearRepositorioLiquidacionesPg(pool);
    servicio = crearServicioTarifas({
      repositorio: crearRepositorioTarifasPg(pool),
      repositorioOrdenes,
      repositorioLiquidaciones,
      servicioMapas: null,
      reloj: { ahora: () => new Date() },
      cotizacionTtlMs: 600_000,
    });
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M7 liquidaciones/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await limpiar();
  await pool.end();
});

test('la migración 022 crea liquidaciones y líneas con sus invariantes', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const { rows } = await pool.query(
    `SELECT to_regclass('tarifas.liquidaciones') AS liquidaciones,
            to_regclass('tarifas.liquidacion_ordenes') AS lineas,
            to_regclass('tarifas.tarifas_liquidaciones_conductor_idx') AS indice_conductor,
            to_regclass('tarifas.tarifas_liquidaciones_estado_idx') AS indice_estado`,
  );
  assert.ok(rows[0].liquidaciones, 'falta tarifas.liquidaciones');
  assert.ok(rows[0].lineas, 'falta tarifas.liquidacion_ordenes');
  assert.ok(rows[0].indice_conductor, 'falta el índice por conductor');
  assert.ok(rows[0].indice_estado, 'falta el índice por estado');

  const restricciones = await pool.query(
    `SELECT conname, pg_get_constraintdef(oid) AS definicion
       FROM pg_constraint
      WHERE conrelid IN (
        'tarifas.liquidaciones'::regclass, 'tarifas.liquidacion_ordenes'::regclass
      )
        AND contype IN ('u', 'c')`,
  );
  const definiciones = restricciones.rows.map((fila) => fila.definicion).join('\n');
  assert.match(definiciones, /conductor_usuario_id, desde, hasta/);
  assert.match(definiciones, /UNIQUE \(orden_id\)/);
  assert.match(definiciones, /hasta >= desde/);
  assert.match(definiciones, /comision_centavos \+ neto_centavos\)? = importe_centavos/);

  // Una liquidación liquidada exige su asiento de pago simulado completo.
  const conductor = await usuarioDePrueba('chofer');
  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.liquidaciones
         (id, conductor_usuario_id, desde, hasta, estado, moneda, total_bruto_centavos,
          comision_centavos, total_neto_centavos, cantidad_ordenes, creado_en, actualizado_en)
       VALUES ($1, $2, CURRENT_DATE, CURRENT_DATE, 'liquidada', 'ARS', 100, 20, 80, 1,
               NOW(), NOW())`,
      [randomUUID(), conductor],
    ),
    (error) => error.code === '23514',
  );
});

test('el UNIQUE (orden_id) impide incluir una orden en dos liquidaciones', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const operador = await usuarioDePrueba('operador');
  const desde = diaUtc();
  const orden = await ordenDePrueba({ conductorUsuarioId: conductor, usuarioId: cliente });

  const creada = await servicio.crearLiquidacion({
    actor: { id: operador, rol: 'operador' },
    conductorUsuarioId: conductor,
    desde,
    hasta: desde,
  });
  assert.equal(creada.creada, true);
  assert.equal(creada.lineas.length, 1);

  // Repetir el alta directa del adaptador devuelve la misma liquidación y no una segunda línea.
  const { liquidacion, lineas } = await liquidacionDirecta({
    conductorUsuarioId: conductor, actorUsuarioId: operador, desde, hasta: desde,
  });
  // La orden ya no es candidata: no hay líneas, y el alta no puede inventar un asiento vacío.
  assert.equal(lineas.length, 0);
  const repetida = await repositorioLiquidaciones.crearSiFalta({
    liquidacion: { ...liquidacion, desde, hasta: desde },
    lineas: [],
  });
  assert.equal(repetida.creada, false);
  assert.equal(repetida.liquidacion.id, creada.liquidacion.id);

  // El índice único rechaza una segunda línea para la misma orden aunque la liquidación exista.
  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.liquidacion_ordenes
         (id, liquidacion_id, orden_id, viaje_id, importe_centavos, comision_centavos,
          neto_centavos, moneda, capturado_en, creado_en)
       VALUES ($1, $2, $3, $4, 100, 20, 80, 'ARS', NOW(), NOW())`,
      [randomUUID(), creada.liquidacion.id, orden.id, orden.viajeId],
    ),
    (error) => error.code === '23505',
  );

  assert.equal(await contarLiquidaciones(conductor), 1);
  const { rows: conteoLineas } = await pool.query(
    `SELECT count(*)::integer AS total FROM tarifas.liquidacion_ordenes
      WHERE liquidacion_id = $1`,
    [creada.liquidacion.id],
  );
  assert.equal(conteoLineas[0].total, 1);
});

test('dos crearSiFalta concurrentes con la misma clave crean una sola liquidación',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const cliente = await usuarioDePrueba();
    const conductor = await usuarioDePrueba('chofer');
    const operador = await usuarioDePrueba('operador');
    const desde = diaUtc();
    await ordenDePrueba({
      conductorUsuarioId: conductor, usuarioId: cliente, importeCentavos: 100_000,
    });
    await ordenDePrueba({
      conductorUsuarioId: conductor, usuarioId: cliente, importeCentavos: 50_000,
    });

    const preparada = await liquidacionDirecta({
      conductorUsuarioId: conductor, actorUsuarioId: operador, desde, hasta: desde,
    });
    assert.equal(preparada.lineas.length, 2);
    const otra = { ...preparada, liquidacion: { ...preparada.liquidacion, id: randomUUID() } };
    otra.lineas = preparada.lineas.map((linea) => new LineaLiquidacion({
      ...linea, id: randomUUID(), liquidacionId: otra.liquidacion.id,
    }));

    const [primera, segunda] = await Promise.all([
      repositorioLiquidaciones.crearSiFalta(preparada),
      repositorioLiquidaciones.crearSiFalta(otra),
    ]);

    assert.equal(primera.liquidacion.id, segunda.liquidacion.id);
    assert.equal(
      [primera.creada, segunda.creada].filter(Boolean).length,
      1,
      'sólo una transacción debe insertar la liquidación',
    );
    assert.equal(primera.lineas.length, 2);
    assert.equal(segunda.lineas.length, 2);
    assert.equal(await contarLiquidaciones(conductor), 1);

    const { rows } = await pool.query(
      `SELECT count(*)::integer AS total FROM tarifas.liquidacion_ordenes
        WHERE liquidacion_id = $1`,
      [primera.liquidacion.id],
    );
    assert.equal(rows[0].total, 2);
  });

test('un período solapado del mismo conductor se rechaza', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const operador = await usuarioDePrueba('operador');
  const desde = diaUtc();
  const manana = diaUtc(new Date(Date.now() + 86_400_000));
  await ordenDePrueba({ conductorUsuarioId: conductor, usuarioId: cliente });

  await servicio.crearLiquidacion({
    actor: { id: operador, rol: 'operador' },
    conductorUsuarioId: conductor,
    desde,
    hasta: desde,
  });

  // Otro día con una orden nueva: el período pedido se superpone con el ya liquidado.
  await ordenDePrueba({
    conductorUsuarioId: conductor,
    usuarioId: cliente,
    capturadoEn: new Date(Date.now() + 86_400_000),
  });
  await assert.rejects(
    () => servicio.crearLiquidacion({
      actor: { id: operador, rol: 'operador' },
      conductorUsuarioId: conductor,
      desde,
      hasta: manana,
    }),
    codigoEsperado('PERIODO_SOLAPADO'),
  );
  assert.equal(await contarLiquidaciones(conductor), 1);
});

test('líneas calculadas antes de un reintegro se rechazan como LIQUIDACION_DESACTUALIZADA',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    const cliente = await usuarioDePrueba();
    const conductor = await usuarioDePrueba('chofer');
    const operador = await usuarioDePrueba('operador');
    const desde = diaUtc();
    await ordenDePrueba({
      conductorUsuarioId: conductor, usuarioId: cliente, importeCentavos: 100_000,
    });

    // Se calculan las líneas con lo capturado y, antes de escribir, el operador reintegra.
    const preparada = await liquidacionDirecta({
      conductorUsuarioId: conductor, actorUsuarioId: operador, desde, hasta: desde,
    });
    assert.equal(preparada.lineas.length, 1);
    await servicio.reintegrarOrden({
      actor: { id: operador, rol: 'operador' },
      ordenId: preparada.lineas[0].ordenId,
      importe: 40_000 / 100,
      motivo: 'Reintegro entre el cálculo y la escritura de la liquidación.',
    });

    await assert.rejects(
      () => repositorioLiquidaciones.crearSiFalta(preparada),
      codigoEsperado('LIQUIDACION_DESACTUALIZADA'),
    );
    assert.equal(await contarLiquidaciones(conductor), 0);
  });

test('una orden liquidada rechaza el reintegro y el ledger queda consistente', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const operador = await usuarioDePrueba('operador');
  const desde = diaUtc();
  const orden = await ordenDePrueba({
    conductorUsuarioId: conductor, usuarioId: cliente, importeCentavos: 100_000,
  });

  const liquidacion = await servicio.crearLiquidacion({
    actor: { id: operador, rol: 'operador' },
    conductorUsuarioId: conductor,
    desde,
    hasta: desde,
  });
  assert.equal(liquidacion.creada, true);
  assert.equal(liquidacion.lineas.length, 1);

  await assert.rejects(
    () => servicio.reintegrarOrden({
      actor: { id: operador, rol: 'operador' },
      ordenId: orden.id,
      importe: 100,
      motivo: 'Reintegro posterior a la liquidación del conductor.',
    }),
    codigoEsperado('ORDEN_EN_LIQUIDACION'),
  );
  await assert.rejects(
    () => repositorioOrdenes.reintegrar({
      ordenId: orden.id,
      importeCentavos: 100,
      motivo: 'Reintegro directo al adaptador.',
      actorUsuarioId: operador,
      referencia: `sim-ref-${randomUUID()}`,
      ahora: new Date(),
    }),
    codigoEsperado('ORDEN_EN_LIQUIDACION'),
  );

  const fila = await repositorioOrdenes.buscar(orden.id);
  assert.equal(fila.reintegradoCentavos, 0);
  assert.equal(fila.estado, 'capturada');
  assert.equal(
    (await repositorioOrdenes.listarOperaciones(orden.id))
      .filter((operacion) => operacion.tipo === 'reintegro').length,
    0,
  );

  const detalle = await servicio.obtenerLiquidacion({
    actor: { id: conductor, rol: 'chofer' },
    liquidacionId: liquidacion.liquidacion.id,
  });
  assert.equal(detalle.ordenes.length, 1);
  assert.equal(detalle.ordenes[0].importe, 1_000);
});

test('reintegro y liquidación concurrentes no duplican dinero', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const operador = await usuarioDePrueba('operador');
  const desde = diaUtc();
  const orden = await ordenDePrueba({
    conductorUsuarioId: conductor, usuarioId: cliente, importeCentavos: 100_000,
  });

  const [reintegro, liquidacion] = await Promise.allSettled([
    servicio.reintegrarOrden({
      actor: { id: operador, rol: 'operador' },
      ordenId: orden.id,
      importe: 400,
      motivo: 'Reintegro concurrente con la liquidación.',
    }),
    servicio.crearLiquidacion({
      actor: { id: operador, rol: 'operador' },
      conductorUsuarioId: conductor,
      desde,
      hasta: desde,
    }),
  ]);

  const fila = await repositorioOrdenes.buscar(orden.id);
  const detalles = await repositorioLiquidaciones.listarPorConductor({
    conductorUsuarioId: conductor,
    limite: 10,
    desplazamiento: 0,
  });

  if (liquidacion.status === 'fulfilled') {
    const lineas = await repositorioLiquidaciones.listarLineas(
      liquidacion.value.liquidacion.id,
    );
    assert.equal(lineas.length, 1);
    assert.equal(
      lineas[0].importeCentavos + fila.reintegradoCentavos,
      fila.importeCentavos,
      'la línea de la liquidación y el reintegro deben sumar exactamente lo capturado',
    );
    if (reintegro.status === 'fulfilled') {
      assert.equal(fila.reintegradoCentavos, 40_000);
      assert.equal(lineas[0].importeCentavos, 60_000);
    } else {
      assert.equal(reintegro.reason.codigo, 'ORDEN_EN_LIQUIDACION');
      assert.equal(fila.reintegradoCentavos, 0);
      assert.equal(lineas[0].importeCentavos, 100_000);
    }
  } else {
    // La liquidación leyó candidatas antes del reintegro y perdió la revalidación, o leyó
    // después y no encontró nada: en ambos casos el reintegro debe haber ganado.
    assert.ok(
      ['LIQUIDACION_DESACTUALIZADA', 'SIN_ORDENES_LIQUIDABLES']
        .includes(liquidacion.reason.codigo),
      liquidacion.reason.codigo,
    );
    assert.equal(reintegro.status, 'fulfilled');
    assert.equal(fila.reintegradoCentavos, 40_000);
    assert.equal(detalles.total, 0);
    const operaciones = await repositorioOrdenes.listarOperaciones(orden.id);
    assert.equal(
      operaciones.filter((operacion) => operacion.tipo === 'reintegro').length,
      1,
    );
  }
});

test('el pago simulado es idempotente y no reescribe la referencia', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const cliente = await usuarioDePrueba();
  const conductor = await usuarioDePrueba('chofer');
  const operador = await usuarioDePrueba('operador');
  const administrador = await usuarioDePrueba('administrador');
  const desde = diaUtc();
  await ordenDePrueba({ conductorUsuarioId: conductor, usuarioId: cliente });

  const creada = await servicio.crearLiquidacion({
    actor: { id: operador, rol: 'operador' },
    conductorUsuarioId: conductor,
    desde,
    hasta: desde,
  });
  assert.equal(creada.liquidacion.estado, 'pendiente');

  const pagada = await servicio.liquidarLiquidacion({
    actor: { id: operador, rol: 'operador' },
    liquidacionId: creada.liquidacion.id,
  });
  assert.equal(pagada.liquidacion.estado, 'liquidada');
  assert.equal(pagada.liquidacion.referencia, `sim-liq-${creada.liquidacion.id}`);
  assert.equal(pagada.liquidacion.liquidadaPor, operador);
  assert.ok(pagada.liquidacion.liquidadaEn instanceof Date);

  const repetida = await servicio.liquidarLiquidacion({
    actor: { id: administrador, rol: 'administrador' },
    liquidacionId: creada.liquidacion.id,
  });
  assert.deepEqual(repetida.liquidacion, pagada.liquidacion);
  assert.equal(repetida.liquidacion.liquidadaPor, operador);

  const { rows } = await pool.query(
    `SELECT count(*)::integer AS total FROM tarifas.liquidaciones
      WHERE conductor_usuario_id = $1 AND estado = 'liquidada'`,
    [conductor],
  );
  assert.equal(rows[0].total, 1);
});
