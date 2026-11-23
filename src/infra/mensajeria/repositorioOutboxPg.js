const ESQUEMAS_ADMITIDOS = new Set(['despacho', 'tarifas', 'viajes']);

/**
 * Repositorio del outbox transaccional (ADR 12, decisión 2) sobre el esquema del módulo
 * emisor. Las filas se escriben en la misma transacción que el hecho de negocio: para eso
 * `guardar` acepta opcionalmente el cliente de la transacción en curso; sin cliente usa el
 * pool. `reclamarPendientes` es el único punto de reclamo: `FOR UPDATE SKIP LOCKED` asegura
 * que dos relays concurrentes no toman la misma fila a la vez, y el bloqueo se libera al
 * confirmar, de modo que una fila no marcada vuelve a reclamarse (reintento at-least-once; la
 * deduplicación final vive en M8 por `eventoId`).
 *
 * El nombre del esquema se valida contra una lista cerrada antes de interpolarse en el SQL:
 * nunca proviene de la entrada del cliente.
 */
export function crearRepositorioOutboxPg(pool, { esquema }) {
  if (!ESQUEMAS_ADMITIDOS.has(esquema)) {
    throw new TypeError(`Esquema de outbox no admitido: ${esquema}`);
  }

  return {
    async guardar({
      id, tipo, agregadoId, datos = {}, requestId = null, traceparent = null, creadoEn,
    }, cliente = pool) {
      await cliente.query(
        `INSERT INTO ${esquema}.outbox_eventos
           (id, tipo, agregado_id, datos, request_id, traceparent, creado_en,
            proximo_intento_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
        [
          id, tipo, agregadoId, JSON.stringify(datos ?? {}), requestId, traceparent, creadoEn,
        ],
      );
    },

    /**
     * Reclama hasta `lote` filas publicables en una transacción. El `FOR UPDATE SKIP LOCKED`
     * salta las filas que otro relay tiene bloqueadas; el orden `creado_en, id` es estable y
     * coincide con el índice parcial `*_outbox_pendientes_idx`.
     */
    async reclamarPendientes({ lote, ahora }) {
      const cliente = await pool.connect();
      try {
        await cliente.query('BEGIN');
        const { rows } = await cliente.query(
          `SELECT id, tipo, agregado_id, datos, request_id, traceparent, creado_en, intentos
             FROM ${esquema}.outbox_eventos
            WHERE publicado_en IS NULL AND proximo_intento_en <= $2
            ORDER BY creado_en ASC, id ASC
            FOR UPDATE SKIP LOCKED
            LIMIT $1`,
          [lote, ahora],
        );
        await cliente.query('COMMIT');
        return rows.map((fila) => ({
          eventoId: fila.id,
          tipo: fila.tipo,
          agregadoId: fila.agregado_id,
          datos: fila.datos,
          requestId: fila.request_id,
          traceparent: fila.traceparent,
          creadoEn: fila.creado_en,
          intentos: fila.intentos,
        }));
      } catch (error) {
        await cliente.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        cliente.release();
      }
    },

    async marcarPublicada({ eventoId, publicadoEn }) {
      await pool.query(
        `UPDATE ${esquema}.outbox_eventos SET publicado_en = $2 WHERE id = $1`,
        [eventoId, publicadoEn],
      );
    },

    async registrarFallo({ eventoId, error, proximoIntentoEn }) {
      await pool.query(
        `UPDATE ${esquema}.outbox_eventos
            SET intentos = intentos + 1, error = $2, proximo_intento_en = $3
          WHERE id = $1`,
        [eventoId, error, proximoIntentoEn],
      );
    },
  };
}
