import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import {
  Comprobante, IntentoNotificacion, Notificacion, QrVerificacion, Ticket,
} from '../../../dominio/notificaciones/modelos.js';

/**
 * Adaptador PostgreSQL del módulo de notificaciones (esquema `notificaciones`). Una sola
 * fábrica devuelve las cinco familias de repositorios con la forma que consume la
 * composición:
 *
 *   crearRepositoriosNotificacionesPg(pool)
 *     → { notificaciones, eventosProcesados, comprobantes, qrs, tickets }
 *
 * Garantías del motor que acá importan:
 * - `guardarNotificacion` y `guardarComprobante` usan `ON CONFLICT DO NOTHING`: la clave de
 *   negocio única es la idempotencia frente a redeliveries (ADR 12/13).
 * - `registrarIntento` asigna `numero` con `COALESCE(MAX(numero), 0) + 1` dentro del mismo
 *   `INSERT ... SELECT`. Dos registros simultáneos pueden calcular el mismo número; el
 *   índice `UNIQUE(notificacion_id, numero)` rechaza al perdedor con `23505` y el adaptador
 *   reintenta el cálculo hasta ganar. No hay transacción ni bloqueo de fila: la unicidad es
 *   la sección crítica.
 * - `actualizarEstado` de tickets es un `UPDATE ... WHERE id = $1 AND estado = $2`
 *   condicional: dos cambios simultáneos no pueden avanzar el ticket dos veces.
 */

const NOTIFICACION = `id, evento_id, destinatario_usuario_id, tipo, canal, estado, reintentos,
  creado_en, actualizado_en, enviado_en`;
const INTENTO = 'id, notificacion_id, numero, estado, error_codigo, creado_en';
const COMPROBANTE = 'id, referencia_tipo, referencia_id, usuario_id, hash_pdf, creado_en';
const QR = 'id, viaje_id, token_id, expira_en, creado_por, creado_en';
const TICKET = `id, referencia_tipo, referencia_id, motivo, descripcion, estado,
  creado_por_usuario_id, asignado_a_usuario_id, creado_en, actualizado_en, cerrado_en`;

const INTENTOS_REGISTRO_MAXIMOS = 5;

function mapearNotificacion(fila) {
  return fila ? new Notificacion({
    id: fila.id,
    eventoId: fila.evento_id,
    destinatarioUsuarioId: fila.destinatario_usuario_id,
    tipo: fila.tipo,
    canal: fila.canal,
    estado: fila.estado,
    reintentos: fila.reintentos,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    enviadoEn: fila.enviado_en,
  }) : null;
}

function mapearIntento(fila) {
  return fila ? new IntentoNotificacion({
    id: fila.id,
    notificacionId: fila.notificacion_id,
    numero: fila.numero,
    estado: fila.estado,
    errorCodigo: fila.error_codigo,
    creadoEn: fila.creado_en,
  }) : null;
}

function mapearComprobante(fila) {
  return fila ? new Comprobante({
    id: fila.id,
    referenciaTipo: fila.referencia_tipo,
    referenciaId: fila.referencia_id,
    usuarioId: fila.usuario_id,
    hashPdf: fila.hash_pdf,
    creadoEn: fila.creado_en,
  }) : null;
}

function mapearQr(fila) {
  return fila ? new QrVerificacion({
    id: fila.id,
    viajeId: fila.viaje_id,
    tokenId: fila.token_id,
    expiraEn: fila.expira_en,
    creadoPor: fila.creado_por,
    creadoEn: fila.creado_en,
  }) : null;
}

function mapearTicket(fila) {
  return fila ? new Ticket({
    id: fila.id,
    referenciaTipo: fila.referencia_tipo,
    referenciaId: fila.referencia_id,
    motivo: fila.motivo,
    descripcion: fila.descripcion,
    estado: fila.estado,
    creadoPorUsuarioId: fila.creado_por_usuario_id,
    asignadoAUsuarioId: fila.asignado_a_usuario_id,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    cerradoEn: fila.cerrado_en,
  }) : null;
}

function crearRepositorioNotificacionesPg(pool) {
  return {
    async guardarNotificacion(notificacion) {
      const { rows } = await pool.query(
        `INSERT INTO notificaciones.notificaciones
           (id, evento_id, destinatario_usuario_id, tipo, canal, estado, reintentos,
            creado_en, actualizado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         ON CONFLICT (evento_id, destinatario_usuario_id, tipo) DO NOTHING
         RETURNING ${NOTIFICACION}`,
        [
          notificacion.id,
          notificacion.eventoId,
          notificacion.destinatarioUsuarioId,
          notificacion.tipo,
          notificacion.canal,
          notificacion.estado,
          notificacion.reintentos,
          notificacion.creadoEn,
        ],
      );
      return mapearNotificacion(rows[0]);
    },

    async obtenerNotificacion(id) {
      const { rows } = await pool.query(
        `SELECT ${NOTIFICACION} FROM notificaciones.notificaciones WHERE id = $1`,
        [id],
      );
      return mapearNotificacion(rows[0]);
    },

    async listarNotificaciones({ destinatarioUsuarioId, limite, antesDe = null }) {
      const { rows } = await pool.query(
        `SELECT ${NOTIFICACION} FROM notificaciones.notificaciones
          WHERE destinatario_usuario_id = $1
            AND ($2::timestamptz IS NULL OR creado_en < $2)
          ORDER BY creado_en DESC, id DESC
          LIMIT $3`,
        [destinatarioUsuarioId, antesDe, limite],
      );
      return rows.map(mapearNotificacion);
    },

    async registrarIntento({ notificacionId, estado, errorCodigo, creadoEn }) {
      const id = randomUUID();
      for (let intento = 0; intento < INTENTOS_REGISTRO_MAXIMOS; intento += 1) {
        try {
          const { rows } = await pool.query(
            `INSERT INTO notificaciones.intentos_notificacion
               (id, notificacion_id, numero, estado, error_codigo, creado_en)
             SELECT $1, $2, COALESCE(MAX(numero), 0) + 1, $3, $4, $5
               FROM notificaciones.intentos_notificacion
              WHERE notificacion_id = $2
             RETURNING ${INTENTO}`,
            [id, notificacionId, estado, errorCodigo ?? null, creadoEn],
          );
          if (rows[0]) {
            return mapearIntento(rows[0]);
          }
        } catch (error) {
          // Carrera de `numero`: otro registro ganó la unicidad; se recalcula.
          if (error?.code !== '23505') {
            throw error;
          }
        }
      }
      throw new ErrorDeConflicto(
        'INTENTO_NO_REGISTRADO',
        'No se pudo registrar el intento de envío.',
      );
    },

    async listarIntentos({ notificacionId }) {
      const { rows } = await pool.query(
        `SELECT ${INTENTO} FROM notificaciones.intentos_notificacion
          WHERE notificacion_id = $1
          ORDER BY numero ASC`,
        [notificacionId],
      );
      return rows.map(mapearIntento);
    },

    async marcarEnviada({ notificacionId, enviadoEn, actualizadoEn }) {      const { rows } = await pool.query(
        `UPDATE notificaciones.notificaciones
            SET estado = 'enviada', enviado_en = $2, actualizado_en = $3
          WHERE id = $1
          RETURNING ${NOTIFICACION}`,
        [notificacionId, enviadoEn, actualizadoEn],
      );
      return mapearNotificacion(rows[0]);
    },

    // `errorCodigo` llega en el objeto pero no se persiste en la notificación: el código del
    // error vive en el intento (ver el typedef del puerto). La fila sólo acumula reintentos.
    async marcarFallida({ notificacionId, actualizadoEn }) {
      const { rows } = await pool.query(
        `UPDATE notificaciones.notificaciones
            SET estado = 'fallida', reintentos = reintentos + 1, actualizado_en = $2
          WHERE id = $1
          RETURNING ${NOTIFICACION}`,
        [notificacionId, actualizadoEn],
      );
      return mapearNotificacion(rows[0]);
    },

    async listarParaReintentar({ ahora, baseMs, maximo, limite }) {
      const { rows } = await pool.query(
        `SELECT ${NOTIFICACION} FROM notificaciones.notificaciones
          WHERE estado = 'fallida' AND reintentos < $3
            AND actualizado_en + make_interval(secs => $2::double precision * power(2, reintentos) / 1000.0) <= $1
          ORDER BY actualizado_en ASC, id ASC
          LIMIT $4`,
        [ahora, baseMs, maximo, limite],
      );
      return rows.map(mapearNotificacion);
    },
  };
}

function crearRepositorioEventosProcesadosPg(pool) {
  return {
    async marcarProcesado({ eventoId, tipo, procesadoEn }) {
      const { rows } = await pool.query(
        `INSERT INTO notificaciones.eventos_procesados (evento_id, tipo, procesado_en)
         VALUES ($1, $2, $3)
         ON CONFLICT (evento_id) DO NOTHING
         RETURNING evento_id`,
        [eventoId, tipo, procesadoEn],
      );
      return rows.length > 0;
    },

    async estaProcesado(eventoId) {
      const { rows } = await pool.query(
        'SELECT 1 FROM notificaciones.eventos_procesados WHERE evento_id = $1',
        [eventoId],
      );
      return rows.length > 0;
    },
  };
}

function crearRepositorioComprobantesPg(pool) {
  return {
    async guardarComprobante({
      id, referenciaTipo, referenciaId, usuarioId, pdfBytes, hashPdf, creadoEn,
    }) {
      const { rows } = await pool.query(
        `INSERT INTO notificaciones.comprobantes
           (id, referencia_tipo, referencia_id, usuario_id, pdf, hash_pdf, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (referencia_tipo, referencia_id, usuario_id) DO NOTHING
         RETURNING ${COMPROBANTE}`,
        [id, referenciaTipo, referenciaId, usuarioId, pdfBytes, hashPdf, creadoEn],
      );
      return mapearComprobante(rows[0]);
    },

    async buscarPorReferencia({ referenciaTipo, referenciaId, usuarioId }) {
      const { rows } = await pool.query(
        `SELECT ${COMPROBANTE} FROM notificaciones.comprobantes
          WHERE referencia_tipo = $1 AND referencia_id = $2 AND usuario_id = $3`,
        [referenciaTipo, referenciaId, usuarioId],
      );
      return mapearComprobante(rows[0]);
    },

    async obtenerComprobante(id) {
      const { rows } = await pool.query(
        `SELECT ${COMPROBANTE} FROM notificaciones.comprobantes WHERE id = $1`,
        [id],
      );
      return mapearComprobante(rows[0]);
    },

    async listarComprobantes({ usuarioId, limite }) {
      const { rows } = await pool.query(
        `SELECT ${COMPROBANTE} FROM notificaciones.comprobantes
          WHERE usuario_id = $1
          ORDER BY creado_en DESC, id DESC
          LIMIT $2`,
        [usuarioId, limite],
      );
      return rows.map(mapearComprobante);
    },

    async obtenerPdf(comprobanteId) {
      const { rows } = await pool.query(
        'SELECT pdf FROM notificaciones.comprobantes WHERE id = $1',
        [comprobanteId],
      );
      return rows[0]?.pdf ?? null;
    },
  };
}

function crearRepositorioQrsPg(pool) {
  return {
    async guardarQr(qr) {
      const { rows } = await pool.query(
        `INSERT INTO notificaciones.qrs
           (id, viaje_id, token_id, expira_en, creado_por, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${QR}`,
        [qr.id, qr.viajeId, qr.tokenId, qr.expiraEn, qr.creadoPor, qr.creadoEn],
      );
      return mapearQr(rows[0]);
    },
  };
}

function crearRepositorioTicketsPg(pool) {
  return {
    async guardarTicket(ticket) {
      const { rows } = await pool.query(
        `INSERT INTO notificaciones.tickets
           (id, referencia_tipo, referencia_id, motivo, descripcion, estado,
            creado_por_usuario_id, asignado_a_usuario_id, creado_en, actualizado_en, cerrado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, NULL)
         RETURNING ${TICKET}`,
        [
          ticket.id,
          ticket.referenciaTipo,
          ticket.referenciaId,
          ticket.motivo,
          ticket.descripcion,
          ticket.estado,
          ticket.creadoPorUsuarioId,
          ticket.asignadoAUsuarioId,
          ticket.creadoEn,
        ],
      );
      return mapearTicket(rows[0]);
    },

    async obtenerTicket(id) {
      const { rows } = await pool.query(
        `SELECT ${TICKET} FROM notificaciones.tickets WHERE id = $1`,
        [id],
      );
      return mapearTicket(rows[0]);
    },

    async listarTickets({ usuarioId = null, limite }) {
      const conUsuario = usuarioId
        ? { clausula: 'WHERE creado_por_usuario_id = $1', parametros: [usuarioId] }
        : { clausula: '', parametros: [] };
      const { rows } = await pool.query(
        `SELECT ${TICKET} FROM notificaciones.tickets
          ${conUsuario.clausula}
          ORDER BY creado_en DESC, id DESC
          LIMIT $${conUsuario.parametros.length + 1}`,
        [...conUsuario.parametros, limite],
      );
      return rows.map(mapearTicket);
    },

    async actualizarEstado({
      ticketId, estadoEsperado, estadoNuevo, asignadoAUsuarioId = null, cerradoEn = null,
      actualizadoEn,
    }) {
      const { rows } = await pool.query(
        `UPDATE notificaciones.tickets
            SET estado = $3,
                asignado_a_usuario_id = COALESCE($4, asignado_a_usuario_id),
                cerrado_en = COALESCE($5, cerrado_en),
                actualizado_en = $6
          WHERE id = $1 AND estado = $2
          RETURNING ${TICKET}`,
        [ticketId, estadoEsperado, estadoNuevo, asignadoAUsuarioId, cerradoEn, actualizadoEn],
      );
      return mapearTicket(rows[0]);
    },

    async guardarHistorial({
      ticketId, estadoAnterior, estadoNuevo, actorUsuarioId, creadoEn,
    }) {
      await pool.query(
        `INSERT INTO notificaciones.historial_tickets
           (id, ticket_id, estado_anterior, estado_nuevo, actor_usuario_id, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [randomUUID(), ticketId, estadoAnterior, estadoNuevo, actorUsuarioId, creadoEn],
      );
    },
  };
}

/**
 * Fábrica única de los repositorios de M8. La composición consume un solo objeto con las
 * cinco familias; cada familia es una fábrica interna para mantener el módulo cohesionado.
 */
export function crearRepositoriosNotificacionesPg(pool) {
  return {
    notificaciones: crearRepositorioNotificacionesPg(pool),
    eventosProcesados: crearRepositorioEventosProcesadosPg(pool),
    comprobantes: crearRepositorioComprobantesPg(pool),
    qrs: crearRepositorioQrsPg(pool),
    tickets: crearRepositorioTicketsPg(pool),
  };
}
