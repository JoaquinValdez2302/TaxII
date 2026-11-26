import {
  EventoDespacho, Oferta, SolicitudDespacho,
} from '../../../dominio/despacho/modelos.js';

const VIOLACION_UNICIDAD = '23505';

const SOLICITUD = `id, cliente_usuario_id, reserva_id,
  origen_latitud, origen_longitud, origen_direccion,
  destino_latitud, destino_longitud, destino_direccion,
  tipo_vehiculo, plazas, accesible, estado, conductor_usuario_id, vehiculo_id,
  distancia_estimada_m, duracion_estimada_s, busca_hasta, asignada_en,
  cerrada_en, motivo_cierre, creado_en, actualizado_en`;

const OFERTA = `id, solicitud_id, conductor_usuario_id, vehiculo_id, estado,
  distancia_metros, eta_segundos, vence_en, creado_en, respondida_en`;

const EVENTO = 'id, solicitud_id, tipo, actor_usuario_id, datos, creado_en';

function mapearSolicitud(fila) {
  return fila && new SolicitudDespacho({
    id: fila.id,
    clienteUsuarioId: fila.cliente_usuario_id,
    reservaId: fila.reserva_id,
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
    estado: fila.estado,
    conductorUsuarioId: fila.conductor_usuario_id,
    vehiculoId: fila.vehiculo_id,
    estimacion: {
      distanciaMetros: fila.distancia_estimada_m,
      duracionSegundos: fila.duracion_estimada_s,
    },
    buscaHasta: fila.busca_hasta,
    asignadaEn: fila.asignada_en,
    cerradaEn: fila.cerrada_en,
    motivoCierre: fila.motivo_cierre,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  });
}

function mapearOferta(fila) {
  return fila && new Oferta({
    id: fila.id,
    solicitudId: fila.solicitud_id,
    conductorUsuarioId: fila.conductor_usuario_id,
    vehiculoId: fila.vehiculo_id,
    estado: fila.estado,
    distanciaMetros: fila.distancia_metros,
    etaSegundos: fila.eta_segundos,
    venceEn: fila.vence_en,
    creadoEn: fila.creado_en,
    respondidaEn: fila.respondida_en,
  });
}

function mapearEvento(fila) {
  return fila && new EventoDespacho({
    id: fila.id,
    solicitudId: fila.solicitud_id,
    tipo: fila.tipo,
    actorUsuarioId: fila.actor_usuario_id,
    datos: fila.datos,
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
    await cliente.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    cliente.release();
  }
}

export function crearRepositorioDespachoPg(pool) {
  return {
    async crearSolicitud(solicitud) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO despacho.solicitudes (${SOLICITUD})
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
                   $16, $17, $18, $19, $20, $21, $22, $23)
           RETURNING ${SOLICITUD}`,
          [
            solicitud.id, solicitud.clienteUsuarioId, solicitud.reservaId,
            solicitud.origen.latitud, solicitud.origen.longitud, solicitud.origen.direccion,
            solicitud.destino.latitud, solicitud.destino.longitud, solicitud.destino.direccion,
            solicitud.tipoVehiculo, solicitud.plazas, solicitud.accesible, solicitud.estado,
            solicitud.conductorUsuarioId, solicitud.vehiculoId,
            solicitud.estimacion.distanciaMetros, solicitud.estimacion.duracionSegundos,
            solicitud.buscaHasta, solicitud.asignadaEn, solicitud.cerradaEn,
            solicitud.motivoCierre, solicitud.creadoEn, solicitud.actualizadoEn,
          ],
        );
        return mapearSolicitud(rows[0]);
      } catch (error) {
        if (error.code === VIOLACION_UNICIDAD) {
          return null;
        }
        throw error;
      }
    },

    async buscarSolicitud(id) {
      const { rows } = await pool.query(
        `SELECT ${SOLICITUD} FROM despacho.solicitudes WHERE id = $1`,
        [id],
      );
      return rows[0] ? mapearSolicitud(rows[0]) : null;
    },

    async buscarSolicitudPorReserva(reservaId) {
      const { rows } = await pool.query(
        `SELECT ${SOLICITUD} FROM despacho.solicitudes WHERE reserva_id = $1`,
        [reservaId],
      );
      return rows[0] ? mapearSolicitud(rows[0]) : null;
    },

    async buscarSolicitudActivaDeCliente(clienteUsuarioId) {
      const { rows } = await pool.query(
        `SELECT ${SOLICITUD} FROM despacho.solicitudes
         WHERE cliente_usuario_id = $1 AND estado IN ('buscando', 'asignada')`,
        [clienteUsuarioId],
      );
      return rows[0] ? mapearSolicitud(rows[0]) : null;
    },

    async listarSolicitudesDeCliente({ clienteUsuarioId, limite }) {
      const { rows } = await pool.query(
        `SELECT ${SOLICITUD} FROM despacho.solicitudes
         WHERE cliente_usuario_id = $1 ORDER BY creado_en DESC LIMIT $2`,
        [clienteUsuarioId, limite],
      );
      return rows.map(mapearSolicitud);
    },

    /**
     * Cola de operación (GET /operador/solicitudes). Dos consultas sobre el esquema
     * `despacho`: la página y el total. No se usa `count(*) OVER ()` para que un
     * desplazamiento más allá del final siga informando el total real, no cero.
     *
     * `$1` nulo significa «sin filtro de estado» (`todas`). Los conteos salen de subconsultas
     * correlacionadas sobre `despacho.ofertas`: todas las ofertas de la solicitud y sólo las
     * que siguen `ofrecida` con `vence_en` posterior a `$3`, sin esperar a que la tarea de
     * vencimientos haya marcado las expiradas. `count(*)::integer` evita que el bigint de
     * PostgreSQL llegue como texto. El orden `creado_en ASC, id ASC` es el de los índices de
     * `017_despacho_cola_operacion.sql` y da un desempate estable al cursor-desplazamiento.
     * Sólo se lee `despacho.*`; ningún otro esquema participa.
     */
    async listarOperacion({
      estados = null, clienteUsuarioId = null, limite, desplazamiento, ahora,
    }) {
      const filtros = [estados, clienteUsuarioId];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${SOLICITUD},
                  (SELECT count(*)::integer FROM despacho.ofertas o
                    WHERE o.solicitud_id = s.id) AS ofertas_emitidas,
                  (SELECT count(*)::integer FROM despacho.ofertas o
                    WHERE o.solicitud_id = s.id AND o.estado = 'ofrecida'
                      AND o.vence_en > $3) AS ofertas_vigentes
             FROM despacho.solicitudes s
            WHERE ($1::text[] IS NULL OR s.estado = ANY($1::text[]))
              AND ($2::uuid IS NULL OR s.cliente_usuario_id = $2)
            ORDER BY s.creado_en ASC, s.id ASC
            LIMIT $4 OFFSET $5`,
          [...filtros, ahora, limite, desplazamiento],
        ),
        pool.query(
          `SELECT count(*)::integer AS total
             FROM despacho.solicitudes s
            WHERE ($1::text[] IS NULL OR s.estado = ANY($1::text[]))
              AND ($2::uuid IS NULL OR s.cliente_usuario_id = $2)`,
          filtros,
        ),
      ]);

      return {
        solicitudes: pagina.rows.map((fila) => ({
          solicitud: mapearSolicitud(fila),
          ofertasEmitidas: fila.ofertas_emitidas,
          ofertasVigentes: fila.ofertas_vigentes,
        })),
        total: conteo.rows[0]?.total ?? 0,
      };
    },

    async guardarOfertas(ofertas) {
      if (ofertas.length === 0) {
        return [];
      }
      const guardadas = [];
      for (const oferta of ofertas) {
        const { rows } = await pool.query(
          `INSERT INTO despacho.ofertas (${OFERTA})
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (solicitud_id, conductor_usuario_id) DO NOTHING
           RETURNING ${OFERTA}`,
          [
            oferta.id, oferta.solicitudId, oferta.conductorUsuarioId, oferta.vehiculoId,
            oferta.estado, oferta.distanciaMetros, oferta.etaSegundos, oferta.venceEn,
            oferta.creadoEn, oferta.respondidaEn,
          ],
        );
        if (rows[0]) {
          guardadas.push(mapearOferta(rows[0]));
        }
      }
      return guardadas;
    },

    async buscarOferta(id) {
      const { rows } = await pool.query(
        `SELECT ${OFERTA} FROM despacho.ofertas WHERE id = $1`,
        [id],
      );
      return rows[0] ? mapearOferta(rows[0]) : null;
    },

    async listarConductoresOfertados(solicitudId) {
      const { rows } = await pool.query(
        'SELECT conductor_usuario_id FROM despacho.ofertas WHERE solicitud_id = $1',
        [solicitudId],
      );
      return rows.map((fila) => fila.conductor_usuario_id);
    },

    async listarOfertasVigentesDeConductor({ conductorUsuarioId, ahora }) {
      const { rows } = await pool.query(
        `SELECT ${OFERTA} FROM despacho.ofertas
         WHERE conductor_usuario_id = $1 AND estado = 'ofrecida' AND vence_en > $2
         ORDER BY vence_en ASC`,
        [conductorUsuarioId, ahora],
      );
      return rows.map(mapearOferta);
    },

    async responderOferta({ ofertaId, estado, ahora }) {
      const { rows } = await pool.query(
        `UPDATE despacho.ofertas SET estado = $2, respondida_en = $3
         WHERE id = $1 AND estado = 'ofrecida'
         RETURNING ${OFERTA}`,
        [ofertaId, estado, ahora],
      );
      return rows[0] ? mapearOferta(rows[0]) : null;
    },

    /**
     * Reclamo atómico de la solicitud (ADR 4, paso 2). El `FOR UPDATE` sobre la fila de la
     * solicitud es el único punto de serialización: con N conductores aceptando a la vez,
     * N-1 leen `asignada` y abortan.
     */
    async asignar({ solicitudId, ofertaId, conductorUsuarioId, vehiculoId, ahora }) {
      return transaccion(pool, async (cliente) => {
        const { rows: bloqueada } = await cliente.query(
          'SELECT estado FROM despacho.solicitudes WHERE id = $1 FOR UPDATE',
          [solicitudId],
        );
        if (!bloqueada[0] || bloqueada[0].estado !== 'buscando') {
          return null;
        }

        const { rowCount: ofertaTomada } = await cliente.query(
          `UPDATE despacho.ofertas SET estado = 'aceptada', respondida_en = $3
           WHERE id = $1 AND solicitud_id = $2 AND estado = 'ofrecida'`,
          [ofertaId, solicitudId, ahora],
        );
        if (ofertaTomada !== 1) {
          return null;
        }

        await cliente.query(
          `UPDATE despacho.ofertas SET estado = 'descartada', respondida_en = $3
           WHERE solicitud_id = $1 AND id <> $2 AND estado = 'ofrecida'`,
          [solicitudId, ofertaId, ahora],
        );

      // Un conductor que acepta queda ocupado, así que las ofertas que tenga pendientes en
      // OTRAS solicitudes ya no puede tomarlas. Si se las deja vivas, esas solicitudes esperan
      // hasta que venzan por TTL (30 s) para recién entonces ser reofertadas, aunque desde
      // este instante se sabe que no van a prosperar. Descartarlas acá las devuelve de
      // inmediato al circuito: la tarea de vencimientos las reoferta en su próxima pasada.
        await cliente.query(
          `UPDATE despacho.ofertas SET estado = 'descartada', respondida_en = $3
           WHERE conductor_usuario_id = $1 AND solicitud_id <> $2 AND estado = 'ofrecida'`,
          [conductorUsuarioId, solicitudId, ahora],
        );

        const { rows } = await cliente.query(
          `UPDATE despacho.solicitudes
              SET estado = 'asignada', conductor_usuario_id = $2, vehiculo_id = $3,
                  asignada_en = $4, actualizado_en = $4
            WHERE id = $1 AND estado = 'buscando'
            RETURNING ${SOLICITUD}`,
          [solicitudId, conductorUsuarioId, vehiculoId, ahora],
        );
        return rows[0] ? mapearSolicitud(rows[0]) : null;
      });
    },

    async cancelar({ solicitudId, motivo, ahora }) {
      return transaccion(pool, async (cliente) => {
        const { rows } = await cliente.query(
          `UPDATE despacho.solicitudes
              SET estado = 'cancelada', cerrada_en = $2, motivo_cierre = $3,
                  actualizado_en = $2
            WHERE id = $1 AND estado IN ('buscando', 'asignada')
            RETURNING ${SOLICITUD}`,
          [solicitudId, ahora, motivo],
        );
        if (!rows[0]) {
          return null;
        }
        await cliente.query(
          `UPDATE despacho.ofertas SET estado = 'descartada', respondida_en = $2
           WHERE solicitud_id = $1 AND estado = 'ofrecida'`,
          [solicitudId, ahora],
        );
        return mapearSolicitud(rows[0]);
      });
    },

    /**
     * Cierre por finalización del viaje. Condicional a `asignada`, igual que `cancelar` y
     * `reabrir`: si otra operación ya cerró la solicitud, la fila no cambia y M6 continúa.
     */
    async completar({ solicitudId, ahora }) {
      const { rows } = await pool.query(
        `UPDATE despacho.solicitudes
            SET estado = 'completada', cerrada_en = $2, motivo_cierre = 'Viaje finalizado.',
                actualizado_en = $2
          WHERE id = $1 AND estado = 'asignada'
          RETURNING ${SOLICITUD}`,
        [solicitudId, ahora],
      );
      return rows[0] ? mapearSolicitud(rows[0]) : null;
    },

    async reabrir({ solicitudId, buscaHasta, ahora }) {
      const { rows } = await pool.query(
        `UPDATE despacho.solicitudes
            SET estado = 'buscando', conductor_usuario_id = NULL, vehiculo_id = NULL,
                asignada_en = NULL, busca_hasta = $2, actualizado_en = $3
          WHERE id = $1 AND estado = 'asignada'
          RETURNING ${SOLICITUD}`,
        [solicitudId, buscaHasta, ahora],
      );
      return rows[0] ? mapearSolicitud(rows[0]) : null;
    },

    async vencerOfertas({ hasta }) {
      const { rows } = await pool.query(
        `UPDATE despacho.ofertas SET estado = 'vencida', respondida_en = $1
         WHERE estado = 'ofrecida' AND vence_en <= $1
         RETURNING ${OFERTA}`,
        [hasta],
      );
      return rows.map(mapearOferta);
    },

    async cerrarBusquedasAgotadas({ hasta }) {
      const { rows } = await pool.query(
        `UPDATE despacho.solicitudes
            SET estado = 'sin_conductores', cerrada_en = $1, actualizado_en = $1,
                motivo_cierre = 'No se encontraron conductores disponibles.'
          WHERE estado = 'buscando' AND busca_hasta <= $1
          RETURNING ${SOLICITUD}`,
        [hasta],
      );
      return rows.map(mapearSolicitud);
    },

    async listarBuscandoSinOfertasVigentes({ ahora }) {
      const { rows } = await pool.query(
        `SELECT ${SOLICITUD} FROM despacho.solicitudes s
          WHERE s.estado = 'buscando' AND s.busca_hasta > $1
            AND NOT EXISTS (
              SELECT 1 FROM despacho.ofertas o
               WHERE o.solicitud_id = s.id AND o.estado = 'ofrecida' AND o.vence_en > $1
            )`,
        [ahora],
      );
      return rows.map(mapearSolicitud);
    },

    async registrarEvento(evento) {
      const { rows } = await pool.query(
        `INSERT INTO despacho.eventos (${EVENTO})
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${EVENTO}`,
        [
          evento.id, evento.solicitudId, evento.tipo, evento.actorUsuarioId,
          JSON.stringify(evento.datos ?? {}), evento.creadoEn,
        ],
      );
      return mapearEvento(rows[0]);
    },

    async listarEventos(solicitudId) {
      const { rows } = await pool.query(
        `SELECT ${EVENTO} FROM despacho.eventos
         WHERE solicitud_id = $1 ORDER BY creado_en ASC`,
        [solicitudId],
      );
      return rows.map(mapearEvento);
    },
  };
}
