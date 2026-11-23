import { randomUUID } from 'node:crypto';
import {
  PasajeroViaje, TRANSICIONES, TransicionViaje, Viaje,
} from '../../../dominio/viajes/modelos.js';
import { nuevoEventoOutbox } from '../../mensajeria/eventoOutbox.js';
import { crearRepositorioOutboxPg } from '../../mensajeria/repositorioOutboxPg.js';

const VIOLACION_UNICIDAD = '23505';

const VIAJE = `id, solicitud_id, cliente_usuario_id, conductor_usuario_id, vehiculo_id,
  origen_latitud, origen_longitud, origen_direccion,
  destino_latitud, destino_longitud, destino_direccion,
  estado, capacidad_pasajeros, distancia_estimada_m, duracion_estimada_s,
  distancia_recorrida_m, duracion_recorrida_s, observaciones,
  codigo_emitido, intentos_codigo, inicio_bloqueado,
  arribado_en, iniciado_en, finalizado_en, cancelado_en, cancelado_por,
  motivo_cancelacion, cargo_cancelacion, creado_en, actualizado_en`;

const TRANSICION = `id, viaje_id, secuencia, tipo, estado_anterior, estado_nuevo,
  actor_usuario_id, actor_rol, motivo, datos, creado_en`;

const PASAJERO = `id, viaje_id, cliente_usuario_id,
  origen_latitud, origen_longitud, origen_direccion,
  destino_latitud, destino_longitud, destino_direccion,
  estado, desvio_metros, demora_segundos,
  precio_importe, precio_moneda, precio_origen, regla_reparto, precio_detalle,
  incorporado_en, creado_en, actualizado_en`;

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
    capacidadPasajeros: fila.capacidad_pasajeros,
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

function mapearPasajero(fila) {
  return fila && new PasajeroViaje({
    id: fila.id,
    viajeId: fila.viaje_id,
    clienteUsuarioId: fila.cliente_usuario_id,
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
    desvioMetros: fila.desvio_metros,
    demoraSegundos: fila.demora_segundos,
    precio: {
      importe: Number(fila.precio_importe),
      moneda: fila.precio_moneda,
      origen: fila.precio_origen,
      reglaReparto: fila.regla_reparto,
      detalle: fila.precio_detalle,
    },
    incorporadoEn: fila.incorporado_en,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

const ACTIVOS = "('asignado', 'arribado', 'en_curso')";

export function crearRepositorioViajesPg(pool) {
  const outbox = crearRepositorioOutboxPg(pool, { esquema: 'viajes' });
  return {
    async crear(viaje) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO viajes.viajes (${VIAJE})
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                   $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29,
                   $30)
           RETURNING ${VIAJE}`,
          [
            viaje.id, viaje.solicitudId, viaje.clienteUsuarioId, viaje.conductorUsuarioId,
            viaje.vehiculoId,
            viaje.origen.latitud, viaje.origen.longitud, viaje.origen.direccion,
            viaje.destino.latitud, viaje.destino.longitud, viaje.destino.direccion,
            viaje.estado, viaje.capacidadPasajeros ?? 1,
            viaje.estimacion.distanciaMetros, viaje.estimacion.duracionSegundos,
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
        `SELECT ${VIAJE} FROM viajes.viajes v
          WHERE v.estado IN ${ACTIVOS}
            AND (v.cliente_usuario_id = $1 OR EXISTS (
              SELECT 1 FROM viajes.pasajeros p
               WHERE p.viaje_id = v.id AND p.cliente_usuario_id = $1
                 AND p.estado = 'activo'
            ))
          LIMIT 1`,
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
        `SELECT ${VIAJE}, count(*) OVER () AS total FROM viajes.viajes v
          WHERE v.cliente_usuario_id = $1 OR EXISTS (
            SELECT 1 FROM viajes.pasajeros p
             WHERE p.viaje_id = v.id AND p.cliente_usuario_id = $1
          )
          ORDER BY v.creado_en DESC LIMIT $2 OFFSET $3`,
        [clienteUsuarioId, limite, desplazamiento],
      );
      return {
        viajes: rows.map(mapearViaje),
        total: rows[0] ? Number(rows[0].total) : 0,
      };
    },

    /**
     * Historial del conductor (GET /conductores/me/viajes). Dos consultas sobre
     * `viajes.viajes`: la página y el total. No se usa `count(*) OVER ()` para que un
     * desplazamiento más allá del final siga informando el total real, no cero.
     *
     * El orden `creado_en DESC, id DESC` permite que el cursor-desplazamiento no repita ni
     * salte filas y coincide con el índice `viajes_conductor_historial_idx`. Sólo se lee el
     * esquema `viajes`.
     */
    async listarPorConductor({ conductorUsuarioId, limite, desplazamiento = 0 }) {
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${VIAJE} FROM viajes.viajes
            WHERE conductor_usuario_id = $1
            ORDER BY creado_en DESC, id DESC
            LIMIT $2 OFFSET $3`,
          [conductorUsuarioId, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total FROM viajes.viajes
            WHERE conductor_usuario_id = $1`,
          [conductorUsuarioId],
        ),
      ]);

      return {
        viajes: pagina.rows.map(mapearViaje),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    /**
     * Panel de operación (GET /operador/viajes). Dos consultas sobre el esquema `viajes`:
     * la página y el total. No se usa `count(*) OVER ()` para que un desplazamiento más
     * allá del final siga informando el total real, no cero.
     *
     * `$1` nulo significa «sin filtro de estado» (`todos`). `clienteUsuarioId` incluye al
     * pasajero principal y a los acompañantes de `viajes.pasajeros`, igual que
     * `listarPorCliente`. El orden `creado_en DESC, id DESC` es el del índice
     * `viajes_operacion_cola_idx` y da un desempate estable al cursor-desplazamiento.
     * Sólo se lee `viajes.*`; ningún otro esquema participa.
     */
    async listarOperacion({
      estados = null, conductorUsuarioId = null, clienteUsuarioId = null,
      limite, desplazamiento,
    }) {
      const filtros = [estados, conductorUsuarioId, clienteUsuarioId];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${VIAJE}
             FROM viajes.viajes v
            WHERE ($1::text[] IS NULL OR v.estado = ANY($1::text[]))
              AND ($2::uuid IS NULL OR v.conductor_usuario_id = $2)
              AND ($3::uuid IS NULL OR v.cliente_usuario_id = $3 OR EXISTS (
                    SELECT 1 FROM viajes.pasajeros p
                     WHERE p.viaje_id = v.id AND p.cliente_usuario_id = $3))
            ORDER BY v.creado_en DESC, v.id DESC
            LIMIT $4 OFFSET $5`,
          [...filtros, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total
             FROM viajes.viajes v
            WHERE ($1::text[] IS NULL OR v.estado = ANY($1::text[]))
              AND ($2::uuid IS NULL OR v.conductor_usuario_id = $2)
              AND ($3::uuid IS NULL OR v.cliente_usuario_id = $3 OR EXISTS (
                    SELECT 1 FROM viajes.pasajeros p
                     WHERE p.viaje_id = v.id AND p.cliente_usuario_id = $3))`,
          filtros,
        ),
      ]);

      return {
        viajes: pagina.rows.map(mapearViaje),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    async listarPasajerosActivos({ viajeId }) {
      const { rows } = await pool.query(
        `SELECT ${PASAJERO} FROM viajes.pasajeros
          WHERE viaje_id = $1 AND estado = 'activo'
          ORDER BY incorporado_en ASC`,
        [viajeId],
      );
      return rows.map(mapearPasajero);
    },

    async listarPasajeros({ viajeId }) {
      const { rows } = await pool.query(
        `SELECT ${PASAJERO} FROM viajes.pasajeros
          WHERE viaje_id = $1
          ORDER BY incorporado_en ASC`,
        [viajeId],
      );
      return rows.map(mapearPasajero);
    },

    async esPasajeroActivo({ viajeId, clienteUsuarioId }) {
      const { rows } = await pool.query(
        `SELECT 1 FROM viajes.pasajeros
          WHERE viaje_id = $1 AND cliente_usuario_id = $2 AND estado = 'activo'
          LIMIT 1`,
        [viajeId, clienteUsuarioId],
      );
      return Boolean(rows[0]);
    },

    async esPasajero({ viajeId, clienteUsuarioId }) {
      const { rows } = await pool.query(
        `SELECT 1 FROM viajes.pasajeros
          WHERE viaje_id = $1 AND cliente_usuario_id = $2
          LIMIT 1`,
        [viajeId, clienteUsuarioId],
      );
      return Boolean(rows[0]);
    },

    /**
     * Incorporación atómica (ADR 9, decisión 5). Bloquea la fila del viaje antes de contar,
     * así dos incorporaciones simultáneas no pueden ocupar el mismo último lugar (Q-4) ni
     * entrar con el viaje ya iniciado (Q-5).
     */
    async incorporarPasajero({ viajeId, pasajero, capacidadMaxima }) {
      try {
        return await transaccion(pool, async (cliente) => {
          const { rows: viajes } = await cliente.query(
            `SELECT estado, capacidad_pasajeros, cliente_usuario_id
               FROM viajes.viajes WHERE id = $1 FOR UPDATE`,
            [viajeId],
          );
          const viaje = viajes[0];
          if (!viaje) return { pasajero: null, motivo: 'no_encontrado' };
          if (!['asignado', 'arribado'].includes(viaje.estado)) {
            return { pasajero: null, motivo: 'estado_no_permitido' };
          }
          if (viaje.cliente_usuario_id === pasajero.clienteUsuarioId) {
            return { pasajero: null, motivo: 'ya_es_pasajero' };
          }

          const { rows: conteo } = await cliente.query(
            `SELECT count(*)::int AS total FROM viajes.pasajeros
              WHERE viaje_id = $1 AND estado = 'activo'`,
            [viajeId],
          );
          const capacidad = capacidadMaxima ?? viaje.capacidad_pasajeros;
          if (1 + conteo[0].total >= capacidad) {
            return { pasajero: null, motivo: 'sin_capacidad' };
          }

          const { rows: ocupados } = await cliente.query(
            `SELECT 1 FROM viajes.viajes
              WHERE cliente_usuario_id = $1 AND estado IN ${ACTIVOS}
             UNION ALL
             SELECT 1 FROM viajes.pasajeros
              WHERE cliente_usuario_id = $1 AND estado = 'activo'
             LIMIT 1`,
            [pasajero.clienteUsuarioId],
          );
          if (ocupados[0]) return { pasajero: null, motivo: 'cliente_ocupado' };

          const { rows } = await cliente.query(
            `INSERT INTO viajes.pasajeros (${PASAJERO})
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                     $15, $16, $17, $18, $19, $20)
             RETURNING ${PASAJERO}`,
            [
              pasajero.id, pasajero.viajeId, pasajero.clienteUsuarioId,
              pasajero.origen.latitud, pasajero.origen.longitud, pasajero.origen.direccion,
              pasajero.destino.latitud, pasajero.destino.longitud, pasajero.destino.direccion,
              pasajero.estado, pasajero.desvioMetros, pasajero.demoraSegundos,
              pasajero.precio.importe, pasajero.precio.moneda, pasajero.precio.origen,
              pasajero.precio.reglaReparto, JSON.stringify(pasajero.precio.detalle ?? {}),
              pasajero.incorporadoEn, pasajero.creadoEn, pasajero.actualizadoEn,
            ],
          );
          return { pasajero: mapearPasajero(rows[0]), motivo: null };
        });
      } catch (error) {
        if (error.code === VIOLACION_UNICIDAD) {
          const motivo = error.constraint === 'pasajeros_cliente_activo_idx'
            ? 'cliente_ocupado'
            : 'ya_es_pasajero';
          return { pasajero: null, motivo };
        }
        throw error;
      }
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
        `WITH actualizado AS (
           UPDATE viajes.viajes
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
            RETURNING ${VIAJE}
         ), cerrados AS (
           UPDATE viajes.pasajeros p
              SET estado = CASE WHEN a.estado = 'finalizado' THEN 'finalizado' ELSE 'cancelado' END,
                  actualizado_en = $3
             FROM actualizado a
            WHERE p.viaje_id = a.id AND p.estado = 'activo'
              AND a.estado IN ('finalizado', 'cancelado')
            RETURNING 1
         )
         SELECT ${VIAJE} FROM actualizado`,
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
     * Emisión de un token QR (RF-8.3, ADR 13, decisión 2). La fila del viaje se bloquea con
     * `FOR UPDATE` para serializar dos emisiones simultáneas: sin ese bloqueo, la segunda
     * vería una instantánea anterior, su `UPDATE` no invalidaría el token recién insertado y
     * el `INSERT` chocaría con el índice único parcial. Serializadas, la emisión posterior
     * invalida la anterior (`consumido_en` = `emitidoEn` del nuevo token) y gana. El hash
     * entra ya calculado: el repositorio nunca ve el token en claro.
     */
    async guardarTokenQr({ viajeId, tokenHash, emitidoEn, expiraEn, creadoPor }) {
      return transaccion(pool, async (cliente) => {
        const { rows: viaje } = await cliente.query(
          'SELECT 1 FROM viajes.viajes WHERE id = $1 FOR UPDATE',
          [viajeId],
        );
        if (!viaje[0]) {
          return null;
        }

        await cliente.query(
          `UPDATE viajes.qr_tokens
              SET consumido_en = $2
            WHERE viaje_id = $1 AND consumido_en IS NULL`,
          [viajeId, emitidoEn],
        );

        const id = randomUUID();
        const { rows } = await cliente.query(
          `INSERT INTO viajes.qr_tokens
              (id, viaje_id, token_hash, emitido_en, expira_en, consumido_en, creado_por)
           VALUES ($1, $2, $3, $4, $5, NULL, $6)
           RETURNING id, viaje_id, expira_en`,
          [id, viajeId, tokenHash, emitidoEn, expiraEn, creadoPor],
        );
        return { id: rows[0].id, viajeId: rows[0].viaje_id, expiraEn: rows[0].expira_en };
      });
    },

    /**
     * Consumo atómico de un solo uso: el `UPDATE` condicional sólo deja pasar a una
     * transacción, y únicamente si el hash coincide, el token sigue vigente y no expiró.
     */
    async consumirTokenQr({ viajeId, tokenHash, ahora }) {
      const { rows } = await pool.query(
        `UPDATE viajes.qr_tokens
            SET consumido_en = $3
          WHERE viaje_id = $1 AND token_hash = $2
            AND consumido_en IS NULL AND expira_en > $3
          RETURNING id`,
        [viajeId, tokenHash, ahora],
      );
      return rows.length > 0;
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
     * `(viaje_id, secuencia)` impide duplicados si dos transiciones compitieran. La fila del
     * outbox se escribe en la MISMA transacción que la transición (ADR 12, decisión 2): el
     * evento se publica a RabbitMQ después del commit, nunca dentro de la transacción.
     */
    async registrarTransicion(transicion) {
      return transaccion(pool, async (cliente) => {
        const { rows } = await cliente.query(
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
        await outbox.guardar(nuevoEventoOutbox({
          tipo: `viajes.${transicion.tipo}`,
          agregadoId: transicion.viajeId,
          datos: transicion.aEvento().datos,
          creadoEn: transicion.creadoEn,
        }), cliente);
        return mapearTransicion(rows[0]);
      });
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
