import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { Cotizacion, ParametrosTarifa } from '../../../dominio/tarifas/modelos.js';

const PARAMETROS = `id, version, vigente_desde, vigente_hasta, moneda,
  cargo_cancelacion_base_centavos, cargo_cancelacion_por_km_centavos,
  cargo_cancelacion_maximo_centavos, viaje_base_centavos, viaje_por_km_centavos,
  viaje_por_minuto_centavos, comision_pct, creado_en, creado_por`;

const COTIZACION = `id, usuario_id, origen_latitud, origen_longitud, origen_direccion,
  destino_latitud, destino_longitud, destino_direccion, tipo_vehiculo, plazas, accesible,
  distancia_m, duracion_s, importe_centavos, moneda, desglose, regla_reparto,
  parametros_id, version_parametros, expira_en, creado_en`;

function mapearParametros(fila) {
  return fila && new ParametrosTarifa({
    id: fila.id,
    version: fila.version,
    vigenteDesde: fila.vigente_desde,
    vigenteHasta: fila.vigente_hasta,
    moneda: fila.moneda,
    cargoCancelacionBaseCentavos: fila.cargo_cancelacion_base_centavos,
    cargoCancelacionPorKmCentavos: fila.cargo_cancelacion_por_km_centavos,
    cargoCancelacionMaximoCentavos: fila.cargo_cancelacion_maximo_centavos,
    viajeBaseCentavos: fila.viaje_base_centavos,
    viajePorKmCentavos: fila.viaje_por_km_centavos,
    viajePorMinutoCentavos: fila.viaje_por_minuto_centavos,
    // `numeric` llega como string en node-postgres.
    comisionPct: Number(fila.comision_pct),
    creadoEn: fila.creado_en,
    creadoPor: fila.creado_por,
  });
}

function mapearCotizacion(fila) {
  return fila && new Cotizacion({
    id: fila.id,
    usuarioId: fila.usuario_id,
    origen: {
      latitud: fila.origen_latitud,
      longitud: fila.origen_longitud,
      direccion: fila.origen_direccion,
    },
    destino: {
      latitud: fila.destino_latitud,
      longitud: fila.destino_longitud,
      direccion: fila.destino_direccion,
    },
    tipoVehiculo: fila.tipo_vehiculo,
    plazas: fila.plazas,
    accesible: fila.accesible,
    distanciaMetros: fila.distancia_m,
    duracionSegundos: fila.duracion_s,
    totalCentavos: fila.importe_centavos,
    moneda: fila.moneda,
    desglose: fila.desglose,
    reglaReparto: fila.regla_reparto,
    parametrosId: fila.parametros_id,
    versionParametros: fila.version_parametros,
    expiraEn: fila.expira_en,
    creadoEn: fila.creado_en,
  });
}

async function transaccion(pool, ejecutar) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await ejecutar(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}

export function crearRepositorioTarifasPg(pool) {
  return {
    async obtenerVigentes() {
      const { rows } = await pool.query(
        `SELECT ${PARAMETROS} FROM tarifas.parametros WHERE vigente_hasta IS NULL`,
      );
      return mapearParametros(rows[0]);
    },

    /**
     * Reemplazo de versión en una transacción. Bloquea la fila activa antes de cerrarla, de
     * modo que dos reemplazos concurrentes se serializan; si aun así chocan con el índice
     * único de versión o el de versión activa, el error se traduce a un conflicto de dominio.
     */
    async crearParametros(parametros) {
      try {
        return await transaccion(pool, async (cliente) => {
          const { rows: vigentes } = await cliente.query(
            `SELECT id FROM tarifas.parametros WHERE vigente_hasta IS NULL FOR UPDATE`,
          );

          for (const vigente of vigentes) {
            await cliente.query(
              `UPDATE tarifas.parametros SET vigente_hasta = $2
                WHERE id = $1 AND vigente_hasta IS NULL`,
              [vigente.id, parametros.vigenteDesde],
            );
          }

          const { rows } = await cliente.query(
            `INSERT INTO tarifas.parametros
               (id, version, vigente_desde, vigente_hasta, moneda,
                cargo_cancelacion_base_centavos, cargo_cancelacion_por_km_centavos,
                cargo_cancelacion_maximo_centavos, viaje_base_centavos,
                viaje_por_km_centavos, viaje_por_minuto_centavos, comision_pct,
                creado_en, creado_por)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
             RETURNING ${PARAMETROS}`,
            [
              parametros.id, parametros.version, parametros.vigenteDesde,
              parametros.vigenteHasta, parametros.moneda,
              parametros.cargoCancelacionBaseCentavos,
              parametros.cargoCancelacionPorKmCentavos,
              parametros.cargoCancelacionMaximoCentavos,
              parametros.viajeBaseCentavos, parametros.viajePorKmCentavos,
              parametros.viajePorMinutoCentavos, parametros.comisionPct,
              parametros.creadoEn, parametros.creadoPor,
            ],
          );
          return mapearParametros(rows[0]);
        });
      } catch (error) {
        if (error.code === '23505') {
          throw new ErrorDeConflicto(
            'PARAMETROS_TARIFA_EN_CONFLICTO',
            'Otro cambio de parámetros tarifarios se aplicó al mismo tiempo.',
          );
        }
        throw error;
      }
    },

    async guardarCotizacion(cotizacion) {
      const { rows } = await pool.query(
        `INSERT INTO tarifas.cotizaciones
           (id, usuario_id, origen_latitud, origen_longitud, origen_direccion,
            destino_latitud, destino_longitud, destino_direccion, tipo_vehiculo, plazas,
            accesible, distancia_m, duracion_s, importe_centavos, moneda, desglose,
            regla_reparto, parametros_id, version_parametros, expira_en, creado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         RETURNING ${COTIZACION}`,
        [
          cotizacion.id,
          cotizacion.usuarioId,
          cotizacion.origen.latitud,
          cotizacion.origen.longitud,
          cotizacion.origen.direccion,
          cotizacion.destino.latitud,
          cotizacion.destino.longitud,
          cotizacion.destino.direccion,
          cotizacion.tipoVehiculo,
          cotizacion.plazas,
          cotizacion.accesible,
          cotizacion.distanciaMetros,
          cotizacion.duracionSegundos,
          cotizacion.totalCentavos,
          cotizacion.moneda,
          JSON.stringify(cotizacion.desglose ?? {}),
          cotizacion.reglaReparto,
          cotizacion.parametrosId,
          cotizacion.versionParametros,
          cotizacion.expiraEn,
          cotizacion.creadoEn,
        ],
      );
      return mapearCotizacion(rows[0]);
    },

    async buscarCotizacion(id) {
      const { rows } = await pool.query(
        `SELECT ${COTIZACION} FROM tarifas.cotizaciones WHERE id = $1`, [id],
      );
      return mapearCotizacion(rows[0]);
    },
  };
}
