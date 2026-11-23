import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import {
  ESTADO_OPERACION_REINTEGRADA, ESTADO_ORDEN_REINTEGRADA_PARCIAL,
  ESTADO_ORDEN_REINTEGRADA_TOTAL, ESTADOS_ORDEN_REINTEGRABLES, OperacionPago, OrdenCobro,
  TIPO_OPERACION_REINTEGRO,
} from '../../../dominio/tarifas/modelos.js';
import { crearRepositorioOutboxPg } from '../../mensajeria/repositorioOutboxPg.js';
import { nuevoEventoOutbox } from '../../mensajeria/eventoOutbox.js';

export const ORDEN = `id, usuario_id, conductor_usuario_id, viaje_id, reserva_id, cotizacion_id,
  tipo, estado, importe_centavos, moneda, comision_centavos, neto_centavos,
  reintegrado_centavos, metodo_pago_id, regla_reparto, detalle, motivo_estado,
  creado_en, actualizado_en, capturado_en`;

const OPERACION = `id, orden_id, tipo, estado, importe_centavos, moneda, referencia, datos,
  ocurrido_en, actor_usuario_id`;

export function mapearOrden(fila) {
  return fila && new OrdenCobro({
    id: fila.id,
    usuarioId: fila.usuario_id,
    conductorUsuarioId: fila.conductor_usuario_id,
    viajeId: fila.viaje_id,
    reservaId: fila.reserva_id,
    cotizacionId: fila.cotizacion_id,
    tipo: fila.tipo,
    estado: fila.estado,
    importeCentavos: fila.importe_centavos,
    moneda: fila.moneda,
    comisionCentavos: fila.comision_centavos,
    netoCentavos: fila.neto_centavos,
    reintegradoCentavos: fila.reintegrado_centavos,
    metodoPagoId: fila.metodo_pago_id,
    reglaReparto: fila.regla_reparto,
    detalle: fila.detalle,
    motivoEstado: fila.motivo_estado,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    capturadoEn: fila.capturado_en,
  });
}

function mapearOperacion(fila) {
  return fila && new OperacionPago({
    id: fila.id,
    ordenId: fila.orden_id,
    tipo: fila.tipo,
    estado: fila.estado,
    importeCentavos: fila.importe_centavos,
    moneda: fila.moneda,
    referencia: fila.referencia,
    datos: fila.datos,
    ocurridoEn: fila.ocurrido_en,
    actorUsuarioId: fila.actor_usuario_id,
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

async function insertarOperacion(cliente, operacion, outbox) {
  const { rows } = await cliente.query(
    `INSERT INTO tarifas.operaciones
       (id, orden_id, tipo, estado, importe_centavos, moneda, referencia, datos,
        ocurrido_en, actor_usuario_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (orden_id, tipo, referencia) DO NOTHING
     RETURNING ${OPERACION}`,
    [
      operacion.id,
      operacion.ordenId,
      operacion.tipo,
      operacion.estado,
      operacion.importeCentavos,
      operacion.moneda,
      operacion.referencia,
      JSON.stringify(operacion.datos ?? {}),
      operacion.ocurridoEn,
      operacion.actorUsuarioId ?? null,
    ],
  );
  if (rows[0]) {
    // Sólo la operación recién insertada genera su evento de outbox: el replay idempotente
    // de la misma `(orden_id, tipo, referencia)` no debe notificar dos veces. La fila va en
    // la misma transacción que la operación (ADR 12, decisión 2) y `datos` lleva la vista
    // pública de la operación (estados e identificadores; nunca `datos` internos ni tarjetas).
    await outbox.guardar(nuevoEventoOutbox({
      tipo: `tarifas.${operacion.tipo}`,
      agregadoId: operacion.ordenId,
      datos: operacion.aPublico(),
      creadoEn: operacion.ocurridoEn,
    }), cliente);
    return mapearOperacion(rows[0]);
  }

  // La misma `(orden_id, tipo, referencia)` ya existía: se devuelve el evento guardado para
  // que el llamador no lo cuente dos veces.
  const { rows: existentes } = await cliente.query(
    `SELECT ${OPERACION} FROM tarifas.operaciones
      WHERE orden_id = $1 AND tipo = $2 AND referencia = $3`,
    [operacion.ordenId, operacion.tipo, operacion.referencia],
  );
  return mapearOperacion(existentes[0]);
}

/**
 * Adaptador PostgreSQL de `RepositorioOrdenes` (esquema `tarifas`, tablas `ordenes` y
 * `operaciones`).
 *
 * La creación es idempotente por las claves de negocio: ante un choque con los índices
 * únicos parciales se devuelve la fila existente en vez de propagar el `23505`. La
 * actualización es condicional (`UPDATE ... WHERE id = $1 AND estado = $n`) y las
 * operaciones se insertan en la misma transacción; así una captura concurrente sólo puede
 * ganar una vez y el historial no se duplica. Los reintegros (RF-7.5) bloquean la orden con
 * `SELECT ... FOR UPDATE` y revalidan estado y saldo antes de escribir el acumulado.
 */
export function crearRepositorioOrdenesPg(pool) {
  const outbox = crearRepositorioOutboxPg(pool, { esquema: 'tarifas' });

  return {
    async crearSiFalta(orden) {
      const { rows } = await pool.query(
        `INSERT INTO tarifas.ordenes
           (id, usuario_id, conductor_usuario_id, viaje_id, reserva_id, cotizacion_id,
            tipo, estado, importe_centavos, moneda, comision_centavos, neto_centavos,
            reintegrado_centavos, metodo_pago_id, regla_reparto, detalle, motivo_estado,
            creado_en, actualizado_en, capturado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
         ON CONFLICT DO NOTHING
         RETURNING ${ORDEN}`,
        [
          orden.id,
          orden.usuarioId,
          orden.conductorUsuarioId ?? null,
          orden.viajeId ?? null,
          orden.reservaId ?? null,
          orden.cotizacionId ?? null,
          orden.tipo,
          orden.estado,
          orden.importeCentavos,
          orden.moneda,
          orden.comisionCentavos ?? null,
          orden.netoCentavos ?? null,
          orden.reintegradoCentavos ?? 0,
          orden.metodoPagoId ?? null,
          orden.reglaReparto,
          JSON.stringify(orden.detalle ?? {}),
          orden.motivoEstado ?? null,
          orden.creadoEn,
          orden.actualizadoEn,
          orden.capturadoEn ?? null,
        ],
      );
      if (rows[0]) return mapearOrden(rows[0]);

      // `ON CONFLICT DO NOTHING` no dice qué índice chocó: se busca por la clave de negocio
      // que corresponde a la orden (viaje en este corte, reserva para M9).
      if (orden.viajeId) {
        const { rows: existentes } = await pool.query(
          `SELECT ${ORDEN} FROM tarifas.ordenes
            WHERE viaje_id = $1 AND usuario_id = $2 AND tipo = $3`,
          [orden.viajeId, orden.usuarioId, orden.tipo],
        );
        return mapearOrden(existentes[0]);
      }
      if (orden.reservaId) {
        const { rows: existentes } = await pool.query(
          `SELECT ${ORDEN} FROM tarifas.ordenes
            WHERE reserva_id = $1 AND usuario_id = $2 AND tipo = $3`,
          [orden.reservaId, orden.usuarioId, orden.tipo],
        );
        return mapearOrden(existentes[0]);
      }
      return null;
    },

    async buscarPorViajeYUsuario({ viajeId, usuarioId, tipo }) {
      const { rows } = await pool.query(
        `SELECT ${ORDEN} FROM tarifas.ordenes
          WHERE viaje_id = $1 AND usuario_id = $2 AND tipo = $3`,
        [viajeId, usuarioId, tipo],
      );
      return mapearOrden(rows[0]);
    },

    async listarPorViaje({ viajeId }) {
      const { rows } = await pool.query(
        `SELECT ${ORDEN} FROM tarifas.ordenes
          WHERE viaje_id = $1
          ORDER BY creado_en ASC, id ASC`,
        [viajeId],
      );
      return rows.map(mapearOrden);
    },

    /**
     * Historial del pagador. Dos consultas para que un desplazamiento más allá del final
     * siga informando el total real, con el mismo orden que el índice
     * `tarifas_ordenes_usuario_idx`.
     */
    async listarPorUsuario({ usuarioId, limite, desplazamiento = 0 }) {
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${ORDEN} FROM tarifas.ordenes
            WHERE usuario_id = $1
            ORDER BY creado_en DESC, id DESC
            LIMIT $2 OFFSET $3`,
          [usuarioId, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total FROM tarifas.ordenes
            WHERE usuario_id = $1`,
          [usuarioId],
        ),
      ]);

      return {
        ordenes: pagina.rows.map(mapearOrden),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    /**
     * Historial financiero administrativo (corte 4b). Dos consultas parametrizadas —página y
     * `count(*)`— para que un desplazamiento más allá del final siga informando el total real.
     * Los filtros son opcionales y sólo agregan fragmentos fijos; cada valor viaja como
     * parámetro. `desde` compara contra el inicio del día y `hasta` contra el inicio del día
     * siguiente, de modo que la ventana es inclusiva en UTC.
     */
    async listarAdministracion({
      estado = null,
      tipo = null,
      usuarioId = null,
      viajeId = null,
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

      if (estado !== null) agregar((posicion) => `estado = $${posicion}`, estado);
      if (tipo !== null) agregar((posicion) => `tipo = $${posicion}`, tipo);
      if (usuarioId !== null) {
        agregar((posicion) => `usuario_id = $${posicion}`, usuarioId);
      }
      if (viajeId !== null) agregar((posicion) => `viaje_id = $${posicion}`, viajeId);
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
          `SELECT ${ORDEN} FROM tarifas.ordenes
            ${donde}
            ORDER BY creado_en DESC, id DESC
            LIMIT $${filtros.length + 1} OFFSET $${filtros.length + 2}`,
          [...filtros, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total FROM tarifas.ordenes ${donde}`,
          filtros,
        ),
      ]);

      return {
        ordenes: pagina.rows.map(mapearOrden),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    async buscar(id) {
      const { rows } = await pool.query(
        `SELECT ${ORDEN} FROM tarifas.ordenes WHERE id = $1`,
        [id],
      );
      return mapearOrden(rows[0]);
    },

    /**
     * Actualización condicional. Si `desdeEstado` se indica, la fila sólo cambia si sigue en
     * ese estado: dos capturas concurrentes no pueden escribir dos veces. Las operaciones se
     * insertan en la misma transacción y su unicidad las vuelve idempotentes.
     */
    async actualizar(orden, { desdeEstado = null, operaciones = [] } = {}) {
      return transaccion(pool, async (cliente) => {
        const parametros = [
          orden.id,
          orden.estado,
          orden.comisionCentavos ?? null,
          orden.netoCentavos ?? null,
          orden.reintegradoCentavos ?? 0,
          orden.metodoPagoId ?? null,
          orden.motivoEstado ?? null,
          orden.actualizadoEn,
          orden.capturadoEn ?? null,
        ];
        let condicionEstado = '';
        if (desdeEstado) {
          parametros.push(desdeEstado);
          condicionEstado = ` AND estado = $${parametros.length}`;
        }

        const { rows } = await cliente.query(
          `UPDATE tarifas.ordenes
              SET estado = $2,
                  comision_centavos = $3,
                  neto_centavos = $4,
                  reintegrado_centavos = $5,
                  metodo_pago_id = $6,
                  motivo_estado = $7,
                  actualizado_en = $8,
                  capturado_en = $9
            WHERE id = $1${condicionEstado}
            RETURNING ${ORDEN}`,
          parametros,
        );
        if (!rows[0]) return null;

        for (const operacion of operaciones) {
          await insertarOperacion(cliente, operacion, outbox);
        }
        return mapearOrden(rows[0]);
      });
    },

    /**
     * Reintegro total o parcial (RF-7.5). La transacción bloquea la orden con `FOR UPDATE` y
     * revalida estado y saldo antes de escribir, de modo que dos reintegros concurrentes con
     * claves distintas no pueden superar el importe capturado. La operación `reintegro` se
     * inserta en la misma transacción; la referencia la genera el dominio.
     *
     * Desde el corte 5a, una orden incluida en `tarifas.liquidacion_ordenes` lanza
     * `ORDEN_EN_LIQUIDACION` (409): la liquidación se calculó con lo capturado y devolver
     * dinero después dejaría el asiento del conductor inconsistente.
     */
    async reintegrar({
      ordenId, importeCentavos, motivo, actorUsuarioId, referencia, ahora,
    }) {
      return transaccion(pool, async (cliente) => {
        const { rows } = await cliente.query(
          `SELECT ${ORDEN} FROM tarifas.ordenes WHERE id = $1 FOR UPDATE`,
          [ordenId],
        );
        const orden = mapearOrden(rows[0]);
        if (!orden) return null;
        // Una orden que ya pertenece a una liquidación no se reintegra: la liquidación se
        // calculó con lo capturado y una devolución posterior dejaría el asiento inconsistente.
        // La comprobación va después del `FOR UPDATE` para que la carrera con la creación de la
        // liquidación se resuelva en un único orden de bloqueo.
        const { rows: enLiquidacion } = await cliente.query(
          `SELECT 1 FROM tarifas.liquidacion_ordenes WHERE orden_id = $1 LIMIT 1`,
          [ordenId],
        );
        if (enLiquidacion.length > 0) {
          throw new ErrorDeConflicto(
            'ORDEN_EN_LIQUIDACION',
            'La orden de cobro ya pertenece a una liquidación al conductor.',
          );
        }
        if (!ESTADOS_ORDEN_REINTEGRABLES.includes(orden.estado)) {
          return null;
        }
        if (!Number.isInteger(importeCentavos) || importeCentavos <= 0) return null;

        const reintegradoCentavos = (orden.reintegradoCentavos ?? 0) + importeCentavos;
        if (reintegradoCentavos > orden.importeCentavos) return null;

        const { rows: actualizadas } = await cliente.query(
          `UPDATE tarifas.ordenes
              SET reintegrado_centavos = $2,
                  estado = $3,
                  actualizado_en = $4
            WHERE id = $1
            RETURNING ${ORDEN}`,
          [
            orden.id,
            reintegradoCentavos,
            reintegradoCentavos === orden.importeCentavos
              ? ESTADO_ORDEN_REINTEGRADA_TOTAL
              : ESTADO_ORDEN_REINTEGRADA_PARCIAL,
            ahora,
          ],
        );

        const operacion = await insertarOperacion(cliente, new OperacionPago({
          id: randomUUID(),
          ordenId: orden.id,
          tipo: TIPO_OPERACION_REINTEGRO,
          estado: ESTADO_OPERACION_REINTEGRADA,
          importeCentavos,
          moneda: orden.moneda,
          referencia,
          datos: { motivo },
          ocurridoEn: ahora,
          actorUsuarioId,
        }), outbox);

        return { orden: mapearOrden(actualizadas[0]), operacion };
      });
    },

    async registrarOperacion(operacion) {
      // Misma transacción que el `insertarOperacion` interno: la fila de outbox se confirma
      // junto con la operación de negocio (ADR 12, decisión 2).
      return transaccion(pool, (cliente) => insertarOperacion(cliente, operacion, outbox));
    },

    async listarOperaciones(ordenId) {
      const { rows } = await pool.query(
        `SELECT ${OPERACION} FROM tarifas.operaciones
          WHERE orden_id = $1
          ORDER BY ocurrido_en ASC, id ASC`,
        [ordenId],
      );
      return rows.map(mapearOperacion);
    },
  };
}
