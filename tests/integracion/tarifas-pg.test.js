import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositorioTarifasPg } from '../../src/infra/db/tarifas/repositorioTarifasPg.js';
import { crearRepositorioTarifasMemoria } from '../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { Cotizacion, ParametrosTarifa } from '../../src/dominio/tarifas/modelos.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIJO = 'pg-m7-';const ID_PARAMETROS_V2 = '7f3c1f9e-1a2b-4c3d-8e4f-018000000002';
const ID_PARAMETROS_UNICO = '7f3c1f9e-1a2b-4c3d-8e4f-018000000003';
const PARAMETROS_DE_PRUEBA = [ID_PARAMETROS_V2, ID_PARAMETROS_UNICO];

let pool;
let repositorio;
let memoria;
let disponible = false;
const cotizacionesCreadas = new Set();

async function restaurarParametros() {
  if (!pool) return;
  await pool.query(
    'DELETE FROM tarifas.cotizaciones WHERE id = ANY($1::uuid[])',
    [[...cotizacionesCreadas]],
  ).catch(() => {});
  await pool.query(
    'DELETE FROM tarifas.parametros WHERE id = ANY($1::uuid[])',
    [PARAMETROS_DE_PRUEBA],
  ).catch(() => {});
  await pool.query(
    `UPDATE tarifas.parametros SET vigente_hasta = NULL
      WHERE version = 1
        AND NOT EXISTS (SELECT 1 FROM tarifas.parametros WHERE vigente_hasta IS NULL)`,
  ).catch(() => {});
  await pool.query('DELETE FROM identidad.usuarios WHERE email LIKE $1', [`${PREFIJO}%`])
    .catch(() => {});
}

/**
 * Usuario de prueba con email prefijado. La cotización guarda `usuario_id` sin clave foránea
 * fuera de `tarifas`, así que el id se genera acá y la limpieza se hace por el email.
 */
async function usuarioDePrueba() {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO identidad.usuarios
       (id, email, nombre, rol, hash_contrasena, estado, creado_en, actualizado_en)
     VALUES ($1, $2, 'Usuario M7', 'pasajero', 'hash-solo-de-prueba', 'activo', NOW(), NOW())`,
    [id, `${PREFIJO}${randomUUID()}@test.local`],
  );
  return id;
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    pool = crearPool({ DATABASE_URL });
    await aplicarMigraciones(pool, { registrar: () => {} });
    repositorio = crearRepositorioTarifasPg(pool);
    memoria = crearRepositorioTarifasMemoria();
    await restaurarParametros();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M7/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await restaurarParametros();
  await pool.end();
});

function comparable(parametros) {
  const publico = parametros.aPublico();
  return {
    version: publico.version,
    moneda: publico.moneda,
    comisionPct: publico.comisionPct,
    vigenteHasta: publico.vigenteHasta,
    cargoCancelacion: publico.cargoCancelacion,
    viaje: publico.viaje,
  };
}

function cotizacionDePrueba({ parametros, usuarioId = randomUUID() } = {}) {
  const creadoEn = new Date('2026-11-21T14:00:00.000Z');
  return new Cotizacion({
    id: randomUUID(),
    usuarioId,
    origen: { latitud: -34.6037, longitud: -58.3816, direccion: 'Origen M7' },
    destino: { latitud: -34.5889, longitud: -58.393, direccion: 'Destino M7' },
    tipoVehiculo: 'auto',
    plazas: 1,
    accesible: false,
    distanciaMetros: 1_500,
    duracionSegundos: 300,
    totalCentavos: 150_000,
    moneda: 'ARS',
    desglose: {
      kilometros: 1.5,
      minutos: 5,
      baseCentavos: 80_000,
      porKmCentavos: 30_000,
      porMinutoCentavos: 5_000,
      porDistanciaCentavos: 45_000,
      porTiempoCentavos: 25_000,
      subtotalCentavos: 150_000,
      minimoCentavos: 80_000,
      totalCentavos: 150_000,
      versionParametros: parametros.version,
    },
    reglaReparto: 'partes_iguales',
    parametrosId: parametros.id,
    versionParametros: parametros.version,
    expiraEn: new Date(creadoEn.getTime() + 600_000),
    creadoEn,
  });
}

test('la migración 018 deja una sola versión activa con los importes por omisión', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const { rows: tablas } = await pool.query(
    `SELECT to_regclass('tarifas.parametros') AS parametros,
            to_regclass('tarifas.cotizaciones') AS cotizaciones`,
  );
  assert.ok(tablas[0].parametros, 'falta tarifas.parametros');
  assert.ok(tablas[0].cotizaciones, 'falta tarifas.cotizaciones');

  const parametros = await repositorio.obtenerVigentes();
  assert.ok(parametros, 'la migración debe sembrar la versión 1');
  assert.equal(parametros.version, 1);
  assert.equal(parametros.moneda, 'ARS');
  assert.equal(parametros.comisionPct, 20);
  assert.equal(parametros.cargoCancelacionBaseCentavos, 50_000);
  assert.equal(parametros.cargoCancelacionPorKmCentavos, 5_000);
  assert.equal(parametros.cargoCancelacionMaximoCentavos, 300_000);
  assert.equal(parametros.viajeBaseCentavos, 80_000);
  assert.equal(parametros.viajePorKmCentavos, 30_000);
  assert.equal(parametros.viajePorMinutoCentavos, 5_000);
  assert.equal(parametros.vigenteHasta, null);

  const { rows } = await pool.query(
    `SELECT count(*)::integer AS activas,
            count(*) FILTER (WHERE version = 1)::integer AS version_uno
       FROM tarifas.parametros WHERE vigente_hasta IS NULL`,
  );
  assert.equal(rows[0].activas, 1);
  assert.equal(rows[0].version_uno, 1);
});

test('reemplazar parámetros cierra la versión anterior y crea la siguiente', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  await restaurarParametros();
  const vigente = await repositorio.obtenerVigentes();
  assert.equal(vigente.version, 1);

  /*
   * El inicio de la versión 2 se deriva de la versión activa, no se escribe a mano.
   *
   * La migración 018 siembra la versión 1 con `NOW()`, así que su `vigente_desde` es el
   * instante en que se preparó esta base. `crearParametros` cierra la activa poniéndole como
   * fin el inicio de la nueva, y la tabla exige `vigente_hasta >= vigente_desde`. Con una
   * fecha fija acá, cualquier base creada después de ese instante viola el CHECK
   * `parametros_check`, y el test queda roto para siempre, no de forma intermitente.
   *
   * Anclarlo a la versión activa expresa además la relación que esta prueba verifica: la
   * versión nueva empieza exactamente donde termina la anterior.
   */
  const inicioV2 = new Date(new Date(vigente.vigenteDesde).getTime() + 1000);

  const siguiente = new ParametrosTarifa({
    id: ID_PARAMETROS_V2,
    version: 2,
    vigenteDesde: inicioV2,
    vigenteHasta: null,
    moneda: 'USD',
    cargoCancelacionBaseCentavos: 10_000,
    cargoCancelacionPorKmCentavos: 1_000,
    cargoCancelacionMaximoCentavos: 100_000,
    viajeBaseCentavos: 20_000,
    viajePorKmCentavos: 2_000,
    viajePorMinutoCentavos: 100,
    comisionPct: 15,
    creadoEn: inicioV2,
    creadoPor: null,
  });

  const guardada = await repositorio.crearParametros(siguiente);
  assert.equal(guardada.version, 2);
  assert.equal(guardada.moneda, 'USD');

  const { rows } = await pool.query(
    'SELECT vigente_hasta FROM tarifas.parametros WHERE id = $1', [vigente.id],
  );
  assert.ok(rows[0].vigente_hasta, 'la versión anterior debe quedar cerrada');
  assert.equal(
    new Date(rows[0].vigente_hasta).getTime(),
    siguiente.vigenteDesde.getTime(),
  );

  const actual = await repositorio.obtenerVigentes();
  assert.equal(actual.version, 2);
  assert.equal(actual.id, ID_PARAMETROS_V2);

  await restaurarParametros();
  const restaurada = await repositorio.obtenerVigentes();
  assert.equal(restaurada.version, 1);
  assert.equal(restaurada.vigenteHasta, null);
});

test('el índice parcial impide una segunda versión activa', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  await assert.rejects(
    () => pool.query(
      `INSERT INTO tarifas.parametros
         (id, version, vigente_desde, vigente_hasta, moneda,
          cargo_cancelacion_base_centavos, cargo_cancelacion_por_km_centavos,
          cargo_cancelacion_maximo_centavos, viaje_base_centavos, viaje_por_km_centavos,
          viaje_por_minuto_centavos, comision_pct, creado_en, creado_por)
       VALUES ($1, 999, NOW(), NULL, 'ARS', 50000, 5000, 300000, 80000, 30000, 5000, 20,
               NOW(), NULL)`,
      [ID_PARAMETROS_UNICO],
    ),
    (error) => error.code === '23505',
  );

  const { rows } = await pool.query(
    'SELECT count(*)::integer AS total FROM tarifas.parametros WHERE id = $1',
    [ID_PARAMETROS_UNICO],
  );
  assert.equal(rows[0].total, 0);
});

test('la cotización se persiste y el mapping conserva centavos y desglose', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const parametros = await repositorio.obtenerVigentes();
  const usuarioId = await usuarioDePrueba();
  const cotizacion = cotizacionDePrueba({ parametros, usuarioId });
  cotizacionesCreadas.add(cotizacion.id);

  const guardada = await repositorio.guardarCotizacion(cotizacion);
  assert.deepEqual(guardada.aPublico(), cotizacion.aPublico());

  const recuperada = await repositorio.buscarCotizacion(cotizacion.id);
  assert.ok(recuperada);
  assert.equal(recuperada.usuarioId, cotizacion.usuarioId);
  assert.equal(recuperada.totalCentavos, 150_000);
  assert.equal(recuperada.moneda, 'ARS');
  assert.equal(recuperada.parametrosId, parametros.id);
  assert.equal(recuperada.versionParametros, parametros.version);
  assert.equal(recuperada.reglaReparto, 'partes_iguales');
  assert.equal(recuperada.aPublico().importe, 1500);
  assert.equal(recuperada.aPublico().desglose.total, 1500);

  const { rows } = await pool.query(
    `SELECT importe_centavos, moneda, parametros_id, version_parametros,
            desglose->>'totalCentavos' AS total_desglose
       FROM tarifas.cotizaciones WHERE id = $1`,
    [cotizacion.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].importe_centavos, 150_000);
  assert.equal(rows[0].moneda, 'ARS');
  assert.equal(rows[0].parametros_id, parametros.id);
  assert.equal(rows[0].version_parametros, parametros.version);
  assert.equal(Number(rows[0].total_desglose), 150_000);
});

test('memoria y PostgreSQL coinciden en la versión activa y en la forma de la cotización',
  async (t) => {
    if (!disponible) return t.skip('DATABASE_URL no disponible');

    await restaurarParametros();
    const dePg = await repositorio.obtenerVigentes();
    const deMemoria = await memoria.obtenerVigentes();
    assert.deepEqual(comparable(deMemoria), comparable(dePg));

    const usuarioId = await usuarioDePrueba();
    const cotizacionPg = cotizacionDePrueba({ parametros: dePg, usuarioId });
    const cotizacionMemoria = cotizacionDePrueba({ parametros: deMemoria, usuarioId });
    // Misma cotización lógica para comparar la proyección pública, no los identificadores.
    cotizacionMemoria.id = cotizacionPg.id;
    cotizacionesCreadas.add(cotizacionPg.id);

    const guardadaPg = await repositorio.guardarCotizacion(cotizacionPg);
    const guardadaMemoria = await memoria.guardarCotizacion(cotizacionMemoria);
    assert.deepEqual(guardadaMemoria.aPublico(), guardadaPg.aPublico());
  });
