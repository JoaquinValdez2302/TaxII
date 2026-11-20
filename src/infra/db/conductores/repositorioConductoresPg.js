import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { Conductor, Vehiculo, Documento, CalificacionCliente } from '../../../dominio/conductores/modelos.js';

const PERFIL = `id, usuario_id, telefono, biografia, estado_habilitacion,
  motivo_habilitacion, estado_operativo, vehiculo_activo_id, creado_en, actualizado_en`;
const VEHICULO = `id, conductor_id, tipo, patente, marca, modelo, anio,
  capacidad_pasajeros, accesible, estado_habilitacion, motivo_habilitacion, creado_en, actualizado_en`;
const VEHICULO_ADMIN = `v.id, v.conductor_id, v.tipo, v.patente, v.marca, v.modelo, v.anio,
  v.capacidad_pasajeros, v.accesible, v.estado_habilitacion, v.motivo_habilitacion,
  v.creado_en, v.actualizado_en`;
const DOCUMENTO = `id, conductor_id, vehiculo_id, tipo, referencia,
  to_char(vence_en, 'YYYY-MM-DD') AS vence_en, actualizado_en`;

const DOCS_VIGENTES = `
  EXISTS (SELECT 1 FROM conductores.documentos d
    WHERE d.conductor_id = p.id AND d.tipo = 'licencia' AND d.vehiculo_id IS NULL
      AND d.vence_en >= ($1::timestamptz AT TIME ZONE 'UTC')::date)
  AND EXISTS (SELECT 1 FROM conductores.documentos d
    WHERE d.vehiculo_id = v.id AND d.tipo = 'seguro'
      AND d.vence_en >= ($1::timestamptz AT TIME ZONE 'UTC')::date)
  AND EXISTS (SELECT 1 FROM conductores.documentos d
    WHERE d.vehiculo_id = v.id AND d.tipo = 'cedula'
      AND d.vence_en >= ($1::timestamptz AT TIME ZONE 'UTC')::date)`;

function mapearPerfil(f) {
  return f && new Conductor({
    id: f.id, usuarioId: f.usuario_id, telefono: f.telefono,
    biografia: f.biografia, estadoHabilitacion: f.estado_habilitacion,
    motivoHabilitacion: f.motivo_habilitacion,
    estadoOperativo: f.estado_operativo, vehiculoActivoId: f.vehiculo_activo_id,
    creadoEn: f.creado_en, actualizadoEn: f.actualizado_en,
  });
}

function mapearVehiculo(f) {
  return f && new Vehiculo({
    id: f.id, conductorId: f.conductor_id, tipo: f.tipo, patente: f.patente,
    marca: f.marca, modelo: f.modelo, anio: f.anio,
    capacidadPasajeros: f.capacidad_pasajeros, accesible: f.accesible,
    estadoHabilitacion: f.estado_habilitacion, motivoHabilitacion: f.motivo_habilitacion,
    creadoEn: f.creado_en, actualizadoEn: f.actualizado_en,
  });
}

function mapearDocumento(f) {
  return f && new Documento({
    id: f.id, conductorId: f.conductor_id, vehiculoId: f.vehiculo_id,
    tipo: f.tipo, referencia: f.referencia, venceEn: f.vence_en, actualizadoEn: f.actualizado_en,
  });
}

function mapearCalificacion(f) {
  return f && new CalificacionCliente({
    id: f.id, conductorId: f.conductor_id, viajeId: f.viaje_id,
    clienteUsuarioId: f.cliente_usuario_id, puntaje: f.puntaje,
    comentario: f.comentario, creadoEn: f.creado_en,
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

function protegerUnicidad(error, codigo, mensaje) {
  if (error.code === '23505') throw new ErrorDeConflicto(codigo, mensaje);
  throw error;
}

async function perfilBloqueado(cliente, usuarioId) {
  const { rows } = await cliente.query(
    `SELECT ${PERFIL} FROM conductores.perfiles WHERE usuario_id = $1 FOR UPDATE`,
    [usuarioId],
  );
  return rows[0];
}

export function crearRepositorioConductoresPg(pool) {
  return {
    async buscarPerfilPorUsuario(usuarioId) {
      const { rows } = await pool.query(
        `SELECT ${PERFIL} FROM conductores.perfiles WHERE usuario_id = $1`, [usuarioId],
      );
      return mapearPerfil(rows[0]);
    },
    async guardarPerfil(perfil) {
      const { rows } = await pool.query(
        `INSERT INTO conductores.perfiles
           (id, usuario_id, telefono, biografia, estado_habilitacion, motivo_habilitacion,
            estado_operativo, vehiculo_activo_id, creado_en, actualizado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (usuario_id) DO UPDATE SET telefono = EXCLUDED.telefono,
           biografia = EXCLUDED.biografia, actualizado_en = EXCLUDED.actualizado_en
         RETURNING ${PERFIL}`,
        [perfil.id, perfil.usuarioId, perfil.telefono, perfil.biografia,
          perfil.estadoHabilitacion, perfil.motivoHabilitacion,
          perfil.estadoOperativo, perfil.vehiculoActivoId, perfil.creadoEn, perfil.actualizadoEn],
      );
      return mapearPerfil(rows[0]);
    },
    async buscarVehiculo(id) {
      if (!id) return null;
      const { rows } = await pool.query(`SELECT ${VEHICULO} FROM conductores.vehiculos WHERE id = $1`, [id]);
      return mapearVehiculo(rows[0]);
    },
    async listarVehiculos(conductorId) {
      const { rows } = await pool.query(
        `SELECT ${VEHICULO} FROM conductores.vehiculos WHERE conductor_id = $1 ORDER BY creado_en`,
        [conductorId],
      );
      return rows.map(mapearVehiculo);
    },
    /**
     * Cola de habilitación: M3 pagina y cuenta sus perfiles con las dos consultas
     * parametrizadas. La identidad no se consulta acá; M1 la compone en el caso de uso.
     * `id` desempata el orden para que el cursor-desplazamiento sea estable.
     */
    async listarAdministracion({
      estadoHabilitacion = null, estadoOperativo = null, limite, desplazamiento, ahora,
    }) {
      const filtros = [estadoHabilitacion, estadoOperativo];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${PERFIL},
             EXISTS (
               SELECT 1 FROM conductores.documentos d
                WHERE d.conductor_id = p.id AND d.tipo = 'licencia' AND d.vehiculo_id IS NULL
                  AND d.vence_en >= ($5::timestamptz AT TIME ZONE 'UTC')::date
             ) AS licencia_vigente,
             (SELECT count(*)::integer FROM conductores.vehiculos v
               WHERE v.conductor_id = p.id) AS vehiculos,
             (SELECT count(*)::integer FROM conductores.vehiculos v
               WHERE v.conductor_id = p.id AND v.estado_habilitacion = 'pendiente') AS vehiculos_pendientes
            FROM conductores.perfiles p
            WHERE ($1::text IS NULL OR p.estado_habilitacion = $1)
              AND ($2::text IS NULL OR p.estado_operativo = $2)
            ORDER BY p.creado_en ASC, p.id ASC
            LIMIT $3 OFFSET $4`,
          [...filtros, limite, desplazamiento, ahora],
        ),
        pool.query(
          `SELECT count(*)::integer AS total
             FROM conductores.perfiles p
            WHERE ($1::text IS NULL OR p.estado_habilitacion = $1)
              AND ($2::text IS NULL OR p.estado_operativo = $2)`,
          filtros,
        ),
      ]);

      return {
        filas: pagina.rows.map((fila) => ({
          perfil: mapearPerfil(fila),
          licenciaVigente: Boolean(fila.licencia_vigente),
          vehiculos: fila.vehiculos,
          vehiculosPendientes: fila.vehiculos_pendientes,
        })),
        total: conteo.rows[0]?.total ?? 0,
      };
    },
    /**
     * Cola de habilitación de vehículos: M3 pagina y cuenta sus vehículos y calcula la
     * vigencia de licencia, seguro y cédula con sus propios documentos. La identidad se
     * compone en el caso de uso, no acá. `id` desempata el orden para que el cursor-
     * desplazamiento sea estable.
     */
    async listarVehiculosAdministracion({
      estadoHabilitacion = null, conductorUsuarioId = null,
      limite, desplazamiento, ahora,
    }) {
      const filtros = [estadoHabilitacion, conductorUsuarioId];
      const [pagina, conteo] = await Promise.all([
        pool.query(
          `SELECT ${VEHICULO_ADMIN},
             p.usuario_id AS conductor_usuario_id,
             EXISTS (
               SELECT 1 FROM conductores.documentos d
                WHERE d.conductor_id = p.id AND d.tipo = 'licencia' AND d.vehiculo_id IS NULL
                  AND d.vence_en >= ($5::timestamptz AT TIME ZONE 'UTC')::date
             ) AS licencia_vigente,
             EXISTS (
               SELECT 1 FROM conductores.documentos d
                WHERE d.vehiculo_id = v.id AND d.tipo = 'seguro'
                  AND d.vence_en >= ($5::timestamptz AT TIME ZONE 'UTC')::date
             ) AS seguro_vigente,
             EXISTS (
               SELECT 1 FROM conductores.documentos d
                WHERE d.vehiculo_id = v.id AND d.tipo = 'cedula'
                  AND d.vence_en >= ($5::timestamptz AT TIME ZONE 'UTC')::date
             ) AS cedula_vigente
           FROM conductores.vehiculos v
           JOIN conductores.perfiles p ON p.id = v.conductor_id
          WHERE ($1::text IS NULL OR v.estado_habilitacion = $1)
            AND ($2::uuid IS NULL OR p.usuario_id = $2)
          ORDER BY v.creado_en ASC, v.id ASC
          LIMIT $3 OFFSET $4`,
          [...filtros, limite, desplazamiento, ahora],
        ),
        pool.query(
          `SELECT count(*)::integer AS total
             FROM conductores.vehiculos v
             JOIN conductores.perfiles p ON p.id = v.conductor_id
            WHERE ($1::text IS NULL OR v.estado_habilitacion = $1)
              AND ($2::uuid IS NULL OR p.usuario_id = $2)`,
          filtros,
        ),
      ]);

      return {
        filas: pagina.rows.map((fila) => ({
          vehiculo: mapearVehiculo(fila),
          conductorUsuarioId: fila.conductor_usuario_id,
          licenciaVigente: Boolean(fila.licencia_vigente),
          seguroVigente: Boolean(fila.seguro_vigente),
          cedulaVigente: Boolean(fila.cedula_vigente),
        })),
        total: conteo.rows[0]?.total ?? 0,
      };
    },
    async guardarVehiculo(vehiculo) {
      try {
        return await transaccion(pool, async (cliente) => {
          const { rows: perfiles } = await cliente.query(
            `SELECT vehiculo_activo_id, estado_operativo FROM conductores.perfiles
             WHERE id = $1 FOR UPDATE`, [vehiculo.conductorId],
          );
          const { rowCount: existe } = await cliente.query(
            'SELECT 1 FROM conductores.vehiculos WHERE id = $1', [vehiculo.id],
          );
          if (existe && perfiles[0]?.vehiculo_activo_id === vehiculo.id &&
            ['reservado', 'ocupado'].includes(perfiles[0].estado_operativo)) {
            throw new ErrorDeConflicto('VEHICULO_EN_VIAJE', 'No puede modificar el vehículo en un viaje activo.');
          }
          const { rows } = await cliente.query(
            `INSERT INTO conductores.vehiculos
               (id, conductor_id, tipo, patente, marca, modelo, anio, capacidad_pasajeros,
                accesible, estado_habilitacion, motivo_habilitacion, creado_en, actualizado_en)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (id) DO UPDATE SET tipo=EXCLUDED.tipo, patente=EXCLUDED.patente,
               marca=EXCLUDED.marca, modelo=EXCLUDED.modelo, anio=EXCLUDED.anio,
               capacidad_pasajeros=EXCLUDED.capacidad_pasajeros, accesible=EXCLUDED.accesible,
               estado_habilitacion='pendiente', motivo_habilitacion=NULL,
               actualizado_en=EXCLUDED.actualizado_en
             RETURNING ${VEHICULO}`,
            [vehiculo.id, vehiculo.conductorId, vehiculo.tipo, vehiculo.patente,
              vehiculo.marca, vehiculo.modelo, vehiculo.anio, vehiculo.capacidadPasajeros,
              vehiculo.accesible, vehiculo.estadoHabilitacion, vehiculo.motivoHabilitacion,
              vehiculo.creadoEn, vehiculo.actualizadoEn],
          );
          await cliente.query(
            `UPDATE conductores.perfiles SET estado_operativo = 'no_disponible', actualizado_en = $2
             WHERE vehiculo_activo_id = $1 AND estado_operativo = 'disponible'`,
            [vehiculo.id, vehiculo.actualizadoEn],
          );
          return mapearVehiculo(rows[0]);
        });
      } catch (error) {
        protegerUnicidad(error, 'PATENTE_DUPLICADA', 'La patente ya está registrada.');
      }
    },
    async listarDocumentos(conductorId) {
      const { rows } = await pool.query(
        `SELECT ${DOCUMENTO} FROM conductores.documentos WHERE conductor_id = $1 ORDER BY tipo, vehiculo_id`,
        [conductorId],
      );
      return rows.map(mapearDocumento);
    },
    async guardarDocumento(documento) {
      return transaccion(pool, async (cliente) => {
        const { rows: perfiles } = await cliente.query(
          `SELECT estado_operativo, vehiculo_activo_id FROM conductores.perfiles
            WHERE id = $1 FOR UPDATE`, [documento.conductorId],
        );
        if (['reservado', 'ocupado'].includes(perfiles[0]?.estado_operativo) &&
          (documento.vehiculoId === null || perfiles[0].vehiculo_activo_id === documento.vehiculoId)) {
          throw new ErrorDeConflicto('CONDUCTOR_EN_VIAJE', 'No puede cambiar documentos durante una reserva o viaje.');
        }
        if (documento.vehiculoId) {
          await cliente.query('SELECT id FROM conductores.vehiculos WHERE id = $1 FOR UPDATE', [documento.vehiculoId]);
        }
        const conflicto = documento.vehiculoId
          ? '(vehiculo_id, tipo) WHERE vehiculo_id IS NOT NULL'
          : '(conductor_id, tipo) WHERE vehiculo_id IS NULL';
        const { rows } = await cliente.query(
          `INSERT INTO conductores.documentos
             (id, conductor_id, vehiculo_id, tipo, referencia, vence_en, actualizado_en)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT ${conflicto} DO UPDATE SET
             referencia = EXCLUDED.referencia, vence_en = EXCLUDED.vence_en,
             actualizado_en = EXCLUDED.actualizado_en
           RETURNING ${DOCUMENTO}`,
          [documento.id, documento.conductorId, documento.vehiculoId, documento.tipo,
            documento.referencia, documento.venceEn, documento.actualizadoEn],
        );
        if (documento.vehiculoId) {
          await cliente.query(
            `UPDATE conductores.vehiculos SET estado_habilitacion = 'pendiente',
              motivo_habilitacion = NULL, actualizado_en = $2 WHERE id = $1`,
            [documento.vehiculoId, documento.actualizadoEn],
          );
          await cliente.query(
            `UPDATE conductores.perfiles SET estado_operativo='no_disponible', actualizado_en=$2
             WHERE vehiculo_activo_id=$1 AND estado_operativo='disponible'`,
            [documento.vehiculoId, documento.actualizadoEn],
          );
        } else {
          await cliente.query(
            `UPDATE conductores.perfiles SET estado_habilitacion='pendiente',
              motivo_habilitacion=NULL,
              estado_operativo=CASE WHEN estado_operativo='disponible'
                THEN 'no_disponible' ELSE estado_operativo END,
              actualizado_en=$2 WHERE id=$1`,
            [documento.conductorId, documento.actualizadoEn],
          );
        }
        return mapearDocumento(rows[0]);
      });
    },
    async revisarConductor({ usuarioId, estado, motivo, actorId, ahora }) {
      return transaccion(pool, async (cliente) => {
        const anterior = await perfilBloqueado(cliente, usuarioId);
        if (!anterior) return null;
        if (estado === 'habilitado') {
          const { rowCount } = await cliente.query(
            `SELECT 1 FROM conductores.documentos WHERE conductor_id=$1
             AND vehiculo_id IS NULL AND tipo='licencia'
             AND vence_en >= ($2::timestamptz AT TIME ZONE 'UTC')::date`,
            [anterior.id, ahora],
          );
          if (!rowCount) throw new ErrorDeConflicto('LICENCIA_NO_VIGENTE', 'Es necesaria una licencia vigente.');
        }
        const { rows } = await cliente.query(
          `UPDATE conductores.perfiles SET estado_habilitacion=$2, motivo_habilitacion=$3,
            estado_operativo=CASE WHEN $2 <> 'habilitado' AND estado_operativo='disponible'
              THEN 'no_disponible' ELSE estado_operativo END,
            actualizado_en=$4 WHERE usuario_id=$1 RETURNING ${PERFIL}`,
          [usuarioId, estado, motivo, ahora],
        );
        await cliente.query(
          `INSERT INTO conductores.revisiones (id, conductor_id, vehiculo_id, actor_id,
            estado_anterior, estado_nuevo, motivo, creado_en)
           VALUES ($1,$2,NULL,$3,$4,$5,$6,$7)`,
          [randomUUID(), anterior.id, actorId, anterior.estado_habilitacion, estado, motivo, ahora],
        );
        return mapearPerfil(rows[0]);
      });
    },
    async revisarVehiculo({ vehiculoId, estado, motivo, actorId, ahora }) {
      return transaccion(pool, async (cliente) => {
        const { rows: duenos } = await cliente.query(
          'SELECT conductor_id FROM conductores.vehiculos WHERE id = $1', [vehiculoId],
        );
        if (!duenos.length) return null;
        await cliente.query('SELECT id FROM conductores.perfiles WHERE id = $1 FOR UPDATE', [duenos[0].conductor_id]);
        const { rows: anteriores } = await cliente.query(
          `SELECT ${VEHICULO} FROM conductores.vehiculos WHERE id=$1 FOR UPDATE`, [vehiculoId],
        );
        if (!anteriores.length) return null;
        const anterior = anteriores[0];
        if (estado === 'habilitado') {
          const { rowCount } = await cliente.query(
            `SELECT 1 FROM conductores.perfiles p JOIN conductores.vehiculos v ON v.conductor_id=p.id
             WHERE v.id=$2 AND ${DOCS_VIGENTES}`,
            [ahora, vehiculoId],
          );
          if (!rowCount) throw new ErrorDeConflicto('DOCUMENTACION_NO_VIGENTE', 'Faltan documentos vigentes.');
        }
        const { rows } = await cliente.query(
          `UPDATE conductores.vehiculos SET estado_habilitacion=$2, motivo_habilitacion=$3,
             actualizado_en=$4 WHERE id=$1 RETURNING ${VEHICULO}`,
          [vehiculoId, estado, motivo, ahora],
        );
        if (estado !== 'habilitado') {
          await cliente.query(
            `UPDATE conductores.perfiles SET estado_operativo='no_disponible', actualizado_en=$2
             WHERE vehiculo_activo_id=$1 AND estado_operativo='disponible'`,
            [vehiculoId, ahora],
          );
        }
        await cliente.query(
          `INSERT INTO conductores.revisiones (id,conductor_id,vehiculo_id,actor_id,
             estado_anterior,estado_nuevo,motivo,creado_en)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [randomUUID(), anterior.conductor_id, vehiculoId, actorId,
            anterior.estado_habilitacion, estado, motivo, ahora],
        );
        return mapearVehiculo(rows[0]);
      });
    },
    async listarRevisiones(conductorId) {
      const { rows } = await pool.query(
        `SELECT id, conductor_id, vehiculo_id, actor_id, estado_anterior,
            estado_nuevo, motivo, creado_en FROM conductores.revisiones
         WHERE conductor_id=$1 ORDER BY creado_en DESC`, [conductorId],
      );
      return rows.map((f) => ({
        id: f.id, conductorId: f.conductor_id, vehiculoId: f.vehiculo_id,
        actorId: f.actor_id, estadoAnterior: f.estado_anterior,
        estadoNuevo: f.estado_nuevo, motivo: f.motivo, creadoEn: f.creado_en,
      }));
    },
    async establecerDisponibilidad({ usuarioId, vehiculoId, estado, ahora }) {
      return transaccion(pool, async (cliente) => {
        const perfil = await perfilBloqueado(cliente, usuarioId);
        if (!perfil || ['reservado', 'ocupado'].includes(perfil.estado_operativo)) return null;
        if (estado === 'disponible') {
          const { rowCount } = await cliente.query(
            `SELECT 1 FROM conductores.perfiles p JOIN conductores.vehiculos v
               ON v.id=$2 AND v.conductor_id=p.id
             WHERE p.usuario_id=$3 AND p.estado_habilitacion='habilitado'
               AND v.estado_habilitacion='habilitado' AND ${DOCS_VIGENTES}`,
            [ahora, vehiculoId, usuarioId],
          );
          if (!rowCount) return null;
        }
        const { rows } = await cliente.query(
          `UPDATE conductores.perfiles SET estado_operativo=$2, vehiculo_activo_id=$3,
             actualizado_en=$4 WHERE usuario_id=$1 RETURNING ${PERFIL}`,
          [usuarioId, estado, vehiculoId, ahora],
        );
        return mapearPerfil(rows[0]);
      });
    },
    async reservar({ usuarioId, vehiculoId, tipo, plazas, accesible, ahora }) {
      const { rowCount } = await pool.query(
        `UPDATE conductores.perfiles p SET estado_operativo='reservado', actualizado_en=$1
          FROM conductores.vehiculos v
         WHERE p.usuario_id=$2 AND p.vehiculo_activo_id=$3
           AND p.estado_habilitacion='habilitado' AND p.estado_operativo='disponible'
           AND v.id=$3 AND v.conductor_id=p.id AND v.estado_habilitacion='habilitado'
           AND ($4::text IS NULL OR v.tipo=$4)
           AND v.capacidad_pasajeros >= $5 AND ($6::boolean=false OR v.accesible)
           AND ${DOCS_VIGENTES}`,
        [ahora, usuarioId, vehiculoId, tipo ?? null, plazas, accesible],
      );
      return rowCount === 1;
    },
    async ocupar({ usuarioId, ahora }) {
      const { rowCount } = await pool.query(
        `UPDATE conductores.perfiles p SET estado_operativo='ocupado', actualizado_en=$1
          FROM conductores.vehiculos v
         WHERE p.usuario_id=$2 AND p.estado_operativo='reservado'
           AND p.estado_habilitacion='habilitado'
           AND v.id=p.vehiculo_activo_id AND v.conductor_id=p.id
           AND v.estado_habilitacion='habilitado' AND ${DOCS_VIGENTES}`,
        [ahora, usuarioId],
      );
      return rowCount === 1;
    },
    async liberar({ usuarioId, ahora }) {
      const { rowCount } = await pool.query(
        `UPDATE conductores.perfiles SET estado_operativo='no_disponible', actualizado_en=$2
         WHERE usuario_id=$1 AND estado_operativo IN ('reservado','ocupado')`,
        [usuarioId, ahora],
      );
      return rowCount === 1;
    },
    async liberarReserva({ usuarioId, ahora }) {
      const { rowCount } = await pool.query(
        `UPDATE conductores.perfiles SET estado_operativo='disponible', actualizado_en=$2
         WHERE usuario_id=$1 AND estado_operativo='reservado'`,
        [usuarioId, ahora],
      );
      return rowCount === 1;
    },
    async buscarCalificacion(conductorId, viajeId, clienteUsuarioId) {
      const { rows } = await pool.query(
        `SELECT * FROM conductores.calificaciones_clientes
         WHERE conductor_id=$1 AND viaje_id=$2 AND cliente_usuario_id=$3`,
        [conductorId, viajeId, clienteUsuarioId],
      );
      return mapearCalificacion(rows[0]);
    },
    async guardarCalificacion(calificacion) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO conductores.calificaciones_clientes
             (id,conductor_id,viaje_id,cliente_usuario_id,puntaje,comentario,creado_en)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [calificacion.id, calificacion.conductorId, calificacion.viajeId,
            calificacion.clienteUsuarioId, calificacion.puntaje,
            calificacion.comentario, calificacion.creadoEn],
        );
        return mapearCalificacion(rows[0]);
      } catch (error) {
        protegerUnicidad(error, 'CALIFICACION_DUPLICADA', 'Ya calificó este viaje.');
      }
    },
    async listarCalificaciones(conductorId) {
      const { rows } = await pool.query(
        `SELECT * FROM conductores.calificaciones_clientes
         WHERE conductor_id=$1 ORDER BY creado_en DESC LIMIT 100`, [conductorId],
      );
      return rows.map(mapearCalificacion);
    },
  };
}
