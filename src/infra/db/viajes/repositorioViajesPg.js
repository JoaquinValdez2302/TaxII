import { TRANSICIONES, TransicionViaje, Viaje } from '../../../dominio/viajes/modelos.js';

const VIOLACION_UNICIDAD = '23505';

const VIAJE = `id, solicitud_id, cliente_usuario_id, conductor_usuario_id, vehiculo_id,
  origen_latitud, origen_longitud, origen_direccion,
  destino_latitud, destino_longitud, destino_direccion,
  estado, distancia_estimada_m, duracion_estimada_s,
  distancia_recorrida_m, duracion_recorrida_s, observaciones,
  codigo_emitido, intentos_codigo, inicio_bloqueado,
  arribado_en, iniciado_en, finalizado_en, cancelado_en, cancelado_por,
  motivo_cancelacion, cargo_cancelacion, creado_en, actualizado_en`;

const TRANSICION = `id, viaje_id, secuencia, tipo, estado_anterior, estado_nuevo,
  actor_usuario_id, actor_rol, motivo, datos, creado_en`;

/** `codigo_hash` queda deliberadamente fuera de la proyección: nunca sale de la base. */
function mapearViaje(fila) {
  return fila && new Viaje({
    id: fila.id,
    solicitudId: fila.solicitud_id,
    clienteUsuarioId: fila.cliente_usuario_id,
    conductorUsuarioId: fila.conductor_usuario_id,
    vehiculoId: fila.vehiculo_id,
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
    estado: fila.estado,
    estimacion: {
      distanciaMetros: fila.distancia_estimada_m,
      duracionSegundos: fila.duracion_estimada_s,
    },
    recorrido: fila.distancia_recorrida_m === null ? null : {
      distanciaMetros: fila.distancia_recorrida_m,
      duracionSegundos: fila.duracion_recorrida_s,
      observaciones: fila.observaciones,
    },
    codigoEmitido: fila.codigo_emitido,
    intentosCodigo: fila.intentos_codigo,
    inicioBloqueado: fila.inicio_bloqueado,
    arribadoEn: fila.arribado_en,
    iniciadoEn: fila.iniciado_en,
    finalizadoEn: fila.finalizado_en,
    canceladoEn: fila.cancelado_en,
    canceladoPor: fila.cancelado_por,
    motivoCancelacion: fila.motivo_cancelacion,
    cargoCancelacion: fila.cargo_cancelacion,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

function mapearTransicion(fila) {
  return fila && new TransicionViaje({
    id: fila.id,
    viajeId: fila.viaje_id,
    secuencia: fila.secuencia,
    tipo: fila.tipo,
    estadoAnterior: fila.estado_anterior,
    estadoNuevo: fila.estado_nuevo,
    actorUsuarioId: fila.actor_usuario_id,
    actorRol: fila.actor_rol,
    motivo: fila.motivo,
    datos: fila.datos,
    creadoEn: fila.creado_en,
  });
}

const ACTIVOS = "('asignado', 'arribado', 'en_curso')";

export function crearRepositorioViajesPg(pool) {
  return {
    async crear(viaje) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO viajes.viajes (${VIAJE})
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                   $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29)
           RETURNING ${VIAJE}`,
          [
            viaje.id, viaje.solicitudId, viaje.clienteUsuarioId, viaje.conductorUsuarioId,
            viaje.vehiculoId,
            viaje.origen.latitud, viaje.origen.longitud, viaje.origen.direccion,
            viaje.destino.latitud, viaje.destino.longitud, viaje.destino.direccion,
            viaje.estado, viaje.estimacion.distanciaMetros, viaje.estimacion.duracionSegundos,
            null, null, null,
            false, 0, false,
            null, null, null, null, null,
            null, null, viaje.creadoEn, viaje.actualizadoEn,
          ],
        );
        return mapearViaje(rows[0]);
      } catch (error) {
        if (error.code === VIOLACION_UNICIDAD) {
          return null;
        }
        throw error;
      }
    },

    async buscar(id) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE} FROM viajes.viajes WHERE id = $1`, [id],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    async buscarPorSolicitud(solicitudId) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE} FROM viajes.viajes WHERE solicitud_id = $1`, [solicitudId],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    async buscarActivoDeCliente(clienteUsuarioId) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE} FROM viajes.viajes
          WHERE cliente_usuario_id = $1 AND estado IN ${ACTIVOS}`,
        [clienteUsuarioId],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    async buscarActivoDeConductor(conductorUsuarioId) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE} FROM viajes.viajes
          WHERE conductor_usuario_id = $1 AND estado IN ${ACTIVOS}`,
        [conductorUsuarioId],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    async listarPorCliente({ clienteUsuarioId, limite, desplazamiento = 0 }) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE}, count(*) OVER () AS total FROM viajes.viajes
          WHERE cliente_usuario_id = $1
          ORDER BY creado_en DESC LIMIT $2 OFFSET $3`,
        [clienteUsuarioId, limite, desplazamiento],
      );
      return {
        viajes: rows.map(mapearViaje),
        total: rows[0] ? Number(rows[0].total) : 0,
      };
    },

    async listarPorConductor({ conductorUsuarioId, limite }) {
      const { rows } = await pool.query(
        `SELECT ${VIAJE} FROM viajes.viajes
          WHERE conductor_usuario_id = $1 ORDER BY creado_en DESC LIMIT $2`,
        [conductorUsuarioId, limite],
      );
      return rows.map(mapearViaje);
    },

    /**
     * Transición condicional: el `WHERE` exige que el estado actual sea uno de los que la
     * tabla `TRANSICIONES` autoriza. Dos peticiones simultáneas no pueden ambas avanzar el
     * viaje, porque la segunda no encuentra fila que actualizar.
     */
    async aplicarTransicion({ viajeId, transicion, estadoNuevo, campos, ahora }) {
      const permitidos = TRANSICIONES[transicion].desde;
      const recorrido = campos.recorrido ?? null;
      const { rows } = await pool.query(
        `UPDATE viajes.viajes
            SET estado = $2,
                actualizado_en = $3,
                arribado_en = COALESCE($4, arribado_en),
                iniciado_en = COALESCE($5, iniciado_en),
                finalizado_en = COALESCE($6, finalizado_en),
                cancelado_en = COALESCE($7, cancelado_en),
                cancelado_por = COALESCE($8, cancelado_por),
                motivo_cancelacion = COALESCE($9, motivo_cancelacion),
                cargo_cancelacion = COALESCE($10::jsonb, cargo_cancelacion),
                distancia_recorrida_m = COALESCE($11, distancia_recorrida_m),
                duracion_recorrida_s = COALESCE($12, duracion_recorrida_s),
                observaciones = COALESCE($13, observaciones)
          WHERE id = $1 AND estado = ANY($14::text[])
          RETURNING ${VIAJE}`,
        [
          viajeId, estadoNuevo, ahora,
          campos.arribadoEn ?? null,
          campos.iniciadoEn ?? null,
          campos.finalizadoEn ?? null,
          campos.canceladoEn ?? null,
          campos.canceladoPor ?? null,
          campos.motivoCancelacion ?? null,
          campos.cargoCancelacion ? JSON.stringify(campos.cargoCancelacion) : null,
          recorrido?.distanciaMetros ?? null,
          recorrido?.duracionSegundos ?? null,
          recorrido?.observaciones ?? null,
          permitidos,
        ],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    async emitirCodigo({ viajeId, codigoHash, ahora }) {
      const { rows } = await pool.query(
        `UPDATE viajes.viajes
            SET codigo_hash = $2, codigo_emitido = true, intentos_codigo = 0,
                inicio_bloqueado = false, actualizado_en = $3
          WHERE id = $1
          RETURNING ${VIAJE}`,
        [viajeId, codigoHash, ahora],
      );
      return rows[0] ? mapearViaje(rows[0]) : null;
    },

    /**
     * Compara contra el hash y resuelve el intento en una sola sentencia, de modo que el
     * contador no pierda incrementos ante intentos simultáneos. El acierto consume el código
     * poniendo `codigo_hash` en NULL: de ahí el "un solo uso".
     */
    async verificarCodigo({ viajeId, codigo, intentosMaximos, ahora }) {
      // El CTE bloquea la fila y deja el acierto en una columna propia. Resolver la
      // comparación dentro del SET sería ambiguo: un viaje sin código emitido tiene
      // `codigo_hash` nulo y haría parecer consumido un código que nunca existió.
      const { rows } = await pool.query(
        `WITH previo AS (
           SELECT id, (codigo_hash IS NOT NULL AND codigo_hash = $2) AS acierta
             FROM viajes.viajes
            WHERE id = $1
              FOR UPDATE
         )
         UPDATE viajes.viajes v
            SET codigo_hash = CASE WHEN p.acierta THEN NULL ELSE v.codigo_hash END,
                codigo_emitido = CASE WHEN p.acierta THEN false ELSE v.codigo_emitido END,
                intentos_codigo = CASE WHEN p.acierta
                                       THEN v.intentos_codigo ELSE v.intentos_codigo + 1 END,
                inicio_bloqueado = CASE WHEN p.acierta
                                        THEN v.inicio_bloqueado
                                        ELSE v.intentos_codigo + 1 >= $3 END,
                actualizado_en = $4
           FROM previo p
          WHERE v.id = p.id
          RETURNING p.acierta AS coincide, v.intentos_codigo, v.inicio_bloqueado`,
        [viajeId, codigo, intentosMaximos, ahora],
      );

      if (!rows[0]) {
        return { coincide: false, intentos: 0, bloqueado: false };
      }
      return {
        coincide: rows[0].coincide,
        intentos: rows[0].intentos_codigo,
        bloqueado: rows[0].inicio_bloqueado,
      };
    },

    /**
     * La secuencia se calcula dentro de la misma sentencia que inserta, y el índice único
     * `(viaje_id, secuencia)` impide duplicados si dos transiciones compitieran.
     */
    async registrarTransicion(transicion) {
      const { rows } = await pool.query(
        `INSERT INTO viajes.transiciones (${TRANSICION})
         SELECT $1, $2,
                COALESCE((SELECT max(secuencia) FROM viajes.transiciones WHERE viaje_id = $2), 0) + 1,
                $3, $4, $5, $6, $7, $8, $9::jsonb, $10
         RETURNING ${TRANSICION}`,
        [
          transicion.id, transicion.viajeId, transicion.tipo,
          transicion.estadoAnterior, transicion.estadoNuevo,
          transicion.actorUsuarioId, transicion.actorRol, transicion.motivo,
          JSON.stringify(transicion.datos ?? {}), transicion.creadoEn,
        ],
      );
      return mapearTransicion(rows[0]);
    },

    async listarTransiciones({ viajeId, desdeSecuencia }) {
      const minima = Number.isInteger(desdeSecuencia) ? desdeSecuencia : 0;
      const { rows } = await pool.query(
        `SELECT ${TRANSICION} FROM viajes.transiciones
          WHERE viaje_id = $1 AND secuencia > $2
          ORDER BY secuencia ASC`,
        [viajeId, minima],
      );
      return rows.map(mapearTransicion);
    },
  };
}
