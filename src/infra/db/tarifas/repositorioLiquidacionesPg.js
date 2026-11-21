import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import {
  ESTADO_LIQUIDACION_LIQUIDADA, ESTADOS_ORDEN_LIQUIDABLES, LineaLiquidacion, Liquidacion,
} from '../../../dominio/tarifas/modelos.js';
import { ORDEN, mapearOrden } from './repositorioOrdenesPg.js';

/**
 * Las fechas llegan como `date`; se devuelven como `AAAA-MM-DD` para que la vista pública y el
 * adaptador en memoria expongan exactamente el mismo tipo, sin desplazamientos de zona horaria.
 */
const LIQUIDACION = `id, conductor_usuario_id,
  to_char(desde, 'YYYY-MM-DD') AS desde, to_char(hasta, 'YYYY-MM-DD') AS hasta,
  estado, moneda, total_bruto_centavos, comision_centavos, total_neto_centavos,
  cantidad_ordenes, referencia, creado_por, liquidada_por, creado_en, actualizado_en,
  liquidada_en`;

const LINEA = `id, liquidacion_id, orden_id, viaje_id, importe_centavos, comision_centavos,
  neto_centavos, moneda, capturado_en, creado_en`;

function mapearLiquidacion(fila) {
  return fila && new Liquidacion({
    id: fila.id,
    conductorUsuarioId: fila.conductor_usuario_id,
    desde: fila.desde,
    hasta: fila.hasta,
    estado: fila.estado,
    moneda: fila.moneda,
    totalBrutoCentavos: fila.total_bruto_centavos,
    comisionCentavos: fila.comision_centavos,
    totalNetoCentavos: fila.total_neto_centavos,
    cantidadOrdenes: fila.cantidad_ordenes,
    referencia: fila.referencia,
    creadoPor: fila.creado_por,
    liquidadaPor: fila.liquidada_por,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    liquidadaEn: fila.liquidada_en,
  });
}

function mapearLinea(fila) {
  return fila && new LineaLiquidacion({
    id: fila.id,
    liquidacionId: fila.liquidacion_id,
    ordenId: fila.orden_id,
    viajeId: fila.viaje_id,
    importeCentavos: fila.importe_centavos,
    comisionCentavos: fila.comision_centavos,
    netoCentavos: fila.neto_centavos,
    moneda: fila.moneda,
    capturadoEn: fila.capturado_en,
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

async function listarLineasCon(cliente, liquidacionId) {
  const { rows } = await cliente.query(
    `SELECT ${LINEA} FROM tarifas.liquidacion_ordenes
      WHERE liquidacion_id = $1
      ORDER BY capturado_en ASC NULLS LAST, id ASC`,
    [liquidacionId],
  );
  return rows.map(mapearLinea);
}

async function buscarPorClaveCon(cliente, { conductorUsuarioId, desde, hasta }) {
  const { rows } = await cliente.query(
    `SELECT ${LIQUIDACION} FROM tarifas.liquidaciones
      WHERE conductor_usuario_id = $1 AND desde = $2::date AND hasta = $3::date`,
    [conductorUsuarioId, desde, hasta],
  );
  return mapearLiquidacion(rows[0]);
}

function desactualizada() {
  throw new ErrorDeConflicto(
    'LIQUIDACION_DESACTUALIZADA',
    'Las órdenes cambiaron desde que se calculó la liquidación. Intente nuevamente.',
  );
}

/**
 * Adaptador PostgreSQL de `RepositorioLiquidaciones` (esquema `tarifas`, tablas `liquidaciones`
 * y `liquidacion_ordenes`).
 *
 * `crearSiFalta` es una sola transacción: toma un advisory lock de transacción por conductor,
 * devuelve la liquidación existente si la clave de negocio ya está tomada, rechaza períodos
 * solapados, bloquea **cada orden candidata con `SELECT ... FOR UPDATE` en orden de `id`** y
 * revalida que siga siendo liquidable y que `reintegrado_centavos` sea el mismo que se usó para
 * calcular el bruto. Si algo cambió responde `LIQUIDACION_DESACTUALIZADA`; el operador debe
 * volver a pedir la liquidación. El advisory lock serializa las altas del mismo conductor y el
 * `UNIQUE (orden_id)` de `liquidacion_ordenes` impide que una orden se liquide dos veces.
 *
 * El bloqueo de las órdenes sigue el orden fijado por el ADR 4 para el resto de M7: el
 * reintegro bloquea una única orden, la liquidación bloquea el conjunto ordenado por `id`. El
 * pago (`marcarLiquidada`) es condicional y no toca órdenes.
 */
export function crearRepositorioLiquidacionesPg(pool) {
  async function buscarLiquidacion(id) {
    const { rows } = await pool.query(
      `SELECT ${LIQUIDACION} FROM tarifas.liquidaciones WHERE id = $1`,
      [id],
    );
    return mapearLiquidacion(rows[0]);
  }

  return {
    /**
     * RF-7.8. Órdenes `viaje` del conductor, capturadas o parcialmente reintegradas, con
     * `capturado_en` en la ventana inclusiva y sin liquidación previa. La consulta es de
     * lectura: la verificación real ocurre en `crearSiFalta` bajo bloqueo.
     */
    async listarLiquidables({ conductorUsuarioId, desde, hasta }) {
      const { rows } = await pool.query(
        `SELECT ${ORDEN} FROM tarifas.ordenes o
          WHERE o.tipo = 'viaje'
            AND o.conductor_usuario_id = $1
            AND o.estado = ANY($4::text[])
            AND o.capturado_en >= $2::date
            AND o.capturado_en < ($3::date + interval '1 day')
            AND NOT EXISTS (
              SELECT 1 FROM tarifas.liquidacion_ordenes lo WHERE lo.orden_id = o.id
            )
          ORDER BY o.capturado_en ASC, o.id ASC`,
        [conductorUsuarioId, desde, hasta, ESTADOS_ORDEN_LIQUIDABLES],
      );
      return rows.map(mapearOrden);
    },

    async crearSiFalta({ liquidacion, lineas }) {
      const { conductorUsuarioId, desde, hasta } = liquidacion;

      return transaccion(pool, async (cliente) => {
        // Serializa todas las altas del mismo conductor, incluso las de períodos distintos:
        // el solapamiento y el "una orden en una liquidación" se deciden bajo el mismo lock.
        await cliente.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [
          `liquidacion:${conductorUsuarioId}`,
        ]);

        const existente = await buscarPorClaveCon(cliente, {
          conductorUsuarioId,
          desde,
          hasta,
        });
        if (existente) {
          return {
            liquidacion: existente,
            lineas: await listarLineasCon(cliente, existente.id),
            creada: false,
          };
        }

        const { rows: solapadas } = await cliente.query(
          `SELECT 1 FROM tarifas.liquidaciones
            WHERE conductor_usuario_id = $1
              AND desde <= $3::date
              AND hasta >= $2::date
            LIMIT 1`,
          [conductorUsuarioId, desde, hasta],
        );
        if (solapadas.length > 0) {
          throw new ErrorDeConflicto(
            'PERIODO_SOLAPADO',
            'El conductor ya tiene una liquidación que se superpone con el período pedido.',
          );
        }

        // `ORDER BY id` fija el orden de bloqueo entre transacciones concurrentes, igual que
        // el resto de M7. La lista de líneas ya viene sin órdenes de bruto cero.
        const ids = lineas.map((linea) => linea.ordenId).sort();
        if (ids.length > 0) {
          const { rows: bloqueadas } = await cliente.query(
            `SELECT id, tipo, estado, conductor_usuario_id, importe_centavos,
                    reintegrado_centavos, moneda, capturado_en
               FROM tarifas.ordenes
              WHERE id = ANY($1::uuid[])
              ORDER BY id
              FOR UPDATE`,
            [ids],
          );
          if (bloqueadas.length !== ids.length) desactualizada();

          const porId = new Map(bloqueadas.map((fila) => [fila.id, fila]));
          const desdeMs = Date.parse(`${desde}T00:00:00.000Z`);
          const hastaMs = Date.parse(`${hasta}T00:00:00.000Z`) + 86_400_000;
          for (const linea of lineas) {
            const fila = porId.get(linea.ordenId);
            if (!fila) desactualizada();
            if (fila.tipo !== 'viaje') desactualizada();
            if (fila.conductor_usuario_id !== conductorUsuarioId) desactualizada();
            if (!ESTADOS_ORDEN_LIQUIDABLES.includes(fila.estado)) desactualizada();
            if (!fila.capturado_en) desactualizada();
            const capturadoEn = new Date(fila.capturado_en).getTime();
            if (capturadoEn < desdeMs || capturadoEn >= hastaMs) desactualizada();
            if (fila.reintegrado_centavos !== (linea.reintegradoCentavos ?? 0)) {
              desactualizada();
            }
            if (fila.importe_centavos !==
              linea.importeCentavos + (linea.reintegradoCentavos ?? 0)) {
              desactualizada();
            }
            if (fila.moneda !== linea.moneda) desactualizada();
          }

          const { rows: incluidas } = await cliente.query(
            `SELECT 1 FROM tarifas.liquidacion_ordenes
              WHERE orden_id = ANY($1::uuid[])
              LIMIT 1`,
            [ids],
          );
          if (incluidas.length > 0) desactualizada();
        }

        const { rows: guardadas } = await cliente.query(
          `INSERT INTO tarifas.liquidaciones
             (id, conductor_usuario_id, desde, hasta, estado, moneda,
              total_bruto_centavos, comision_centavos, total_neto_centavos, cantidad_ordenes,
              referencia, creado_por, liquidada_por, creado_en, actualizado_en, liquidada_en)
           VALUES ($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING ${LIQUIDACION}`,
          [
            liquidacion.id,
            conductorUsuarioId,
            desde,
            hasta,
            liquidacion.estado,
            liquidacion.moneda,
            liquidacion.totalBrutoCentavos,
            liquidacion.comisionCentavos,
            liquidacion.totalNetoCentavos,
            liquidacion.cantidadOrdenes,
            liquidacion.referencia ?? null,
            liquidacion.creadoPor ?? null,
            liquidacion.liquidadaPor ?? null,
            liquidacion.creadoEn,
            liquidacion.actualizadoEn,
            liquidacion.liquidadaEn ?? null,
          ],
        );

        for (const linea of lineas) {
          try {
            await cliente.query(
              `INSERT INTO tarifas.liquidacion_ordenes
                 (id, liquidacion_id, orden_id, viaje_id, importe_centavos,
                  comision_centavos, neto_centavos, moneda, capturado_en, creado_en)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [
                linea.id ?? randomUUID(),
                liquidacion.id,
                linea.ordenId,
                linea.viajeId ?? null,
                linea.importeCentavos,
                linea.comisionCentavos,
                linea.netoCentavos,
                linea.moneda,
                linea.capturadoEn ?? null,
                linea.creadoEn ?? liquidacion.creadoEn,
              ],
            );
          } catch (error) {
            // El `UNIQUE (orden_id)` protege la regla "una orden en una sola liquidación"
            // aunque dos períodos de conductores distintos compitan por la misma orden.
            if (error.code === '23505') desactualizada();
            throw error;
          }
        }

        return {
          liquidacion: mapearLiquidacion(guardadas[0]),
          lineas: lineas.map((linea) => new LineaLiquidacion({ ...linea })),
          creada: true,
        };
      });
    },

    buscar: buscarLiquidacion,

    async buscarPorClave({ conductorUsuarioId, desde, hasta }) {
      const { rows } = await pool.query(
        `SELECT ${LIQUIDACION} FROM tarifas.liquidaciones
          WHERE conductor_usuario_id = $1 AND desde = $2::date AND hasta = $3::date`,
        [conductorUsuarioId, desde, hasta],
      );
      return mapearLiquidacion(rows[0]);
    },

    async buscarLiquidacionDeOrden(ordenId) {
      const { rows } = await pool.query(
        `SELECT l.id, l.conductor_usuario_id,
                to_char(l.desde, 'YYYY-MM-DD') AS desde,
                to_char(l.hasta, 'YYYY-MM-DD') AS hasta,
                l.estado, l.moneda, l.total_bruto_centavos, l.comision_centavos,
                l.total_neto_centavos, l.cantidad_ordenes, l.referencia, l.creado_por,
                l.liquidada_por, l.creado_en, l.actualizado_en, l.liquidada_en
           FROM tarifas.liquidaciones l
           JOIN tarifas.liquidacion_ordenes lo ON lo.liquidacion_id = l.id
          WHERE lo.orden_id = $1`,
        [ordenId],
      );
      return mapearLiquidacion(rows[0]);
    },

    async listarLineas(liquidacionId) {
      return listarLineasCon(pool, liquidacionId);
    },

    /**
     * Listado del conductor con orden `desde DESC, creadoEn DESC, id DESC`. Dos consultas para
     * que un desplazamiento más allá del final siga informando el total real.
     */
    async listarPorConductor({ conductorUsuarioId, limite, desplazamiento = 0 }) {
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${LIQUIDACION} FROM tarifas.liquidaciones
            WHERE conductor_usuario_id = $1
            ORDER BY desde DESC, creado_en DESC, id DESC
            LIMIT $2 OFFSET $3`,
          [conductorUsuarioId, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total FROM tarifas.liquidaciones
            WHERE conductor_usuario_id = $1`,
          [conductorUsuarioId],
        ),
      ]);
      return {
        liquidaciones: pagina.rows.map(mapearLiquidacion),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    /**
     * Historial administrativo. `desde`/`hasta` filtran `creado_en` (alta de la liquidación),
     * no el período liquidado, con la misma ventana inclusiva en UTC que las órdenes.
     */
    async listarAdministracion({
      conductorUsuarioId = null,
      estado = null,
      desde = null,
      hasta = null,
      limite,
      desplazamiento = 0,
    }) {
      const condiciones = [];
      const valores = [];
      const agregar = (fragmento, valor) => {
        valores.push(valor);
        condiciones.push(fragmento(valores.length));
      };

      if (conductorUsuarioId !== null) {
        agregar((posicion) => `conductor_usuario_id = $${posicion}`, conductorUsuarioId);
      }
      if (estado !== null) agregar((posicion) => `estado = $${posicion}`, estado);
      if (desde !== null) {
        agregar((posicion) => `creado_en >= $${posicion}::date`, desde);
      }
      if (hasta !== null) {
        agregar(
          (posicion) => `creado_en < ($${posicion}::date + interval '1 day')`,
          hasta,
        );
      }

      const donde = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';
      const filtros = [...valores];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${LIQUIDACION} FROM tarifas.liquidaciones
            ${donde}
            ORDER BY desde DESC, creado_en DESC, id DESC
            LIMIT $${filtros.length + 1} OFFSET $${filtros.length + 2}`,
          [...filtros, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total FROM tarifas.liquidaciones ${donde}`,
          filtros,
        ),
      ]);

      return {
        liquidaciones: pagina.rows.map(mapearLiquidacion),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    /**
     * Pago simulado e idempotente. El `UPDATE ... WHERE estado = 'pendiente'` sólo escribe la
     * primera vez; si la liquidación ya estaba `liquidada` se devuelve la fila vigente sin
     * pisar `referencia`, `liquidadaEn` ni `liquidadaPor`.
     */
    async marcarLiquidada({ liquidacionId, referencia, actorUsuarioId, ahora }) {
      const { rows } = await pool.query(
        `UPDATE tarifas.liquidaciones
            SET estado = $2,
                referencia = $3,
                liquidada_por = $4,
                liquidada_en = $5,
                actualizado_en = $5
          WHERE id = $1 AND estado = 'pendiente'
          RETURNING ${LIQUIDACION}`,
        [liquidacionId, ESTADO_LIQUIDACION_LIQUIDADA, referencia, actorUsuarioId, ahora],
      );
      if (rows[0]) return mapearLiquidacion(rows[0]);
      return buscarLiquidacion(liquidacionId);
    },
  };
}
