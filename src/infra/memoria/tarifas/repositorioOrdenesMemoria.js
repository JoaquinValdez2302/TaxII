import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import {
  ESTADO_OPERACION_REINTEGRADA, ESTADO_ORDEN_REINTEGRADA_PARCIAL,
  ESTADO_ORDEN_REINTEGRADA_TOTAL, ESTADOS_ORDEN_LIQUIDABLES, ESTADOS_ORDEN_REINTEGRABLES,
  OperacionPago, OrdenCobro, TIPO_OPERACION_REINTEGRO,
} from '../../../dominio/tarifas/modelos.js';
import { nuevoEventoOutbox } from '../../mensajeria/eventoOutbox.js';

/**
 * Adaptador en memoria de `RepositorioOrdenes`. Reproduce la semántica del adaptador
 * PostgreSQL: una orden por `(viajeId, usuarioId, tipo)` (o reserva), actualización
 * condicional por estado, historial append-only e idempotencia por
 * `(ordenId, tipo, referencia)`.
 *
 * Los reintegros (RF-7.5) revalidan estado y saldo en la misma sección crítica que la
 * escritura: en el modelo de concurrencia de Node dos llamadas no pueden intercalarse entre la
 * comprobación y el `set`, igual que el `SELECT ... FOR UPDATE` del motor. Las garantías reales
 * del índice y del bloqueo se prueban en `tests/integracion/tarifas-ordenes-pg.test.js` y
 * `tests/integracion/tarifas-reintegros-pg.test.js`.
 *
 * `ordenesEnLiquidacion` es un `Set` compartido con `RepositorioLiquidaciones` en memoria: la
 * composición pasa el mismo objeto a los dos adaptadores para emular el `UNIQUE (orden_id)` de
 * `tarifas.liquidacion_ordenes`. Sin él, el adaptador de liquidaciones no puede marcar órdenes
 * y el reintegro no ve la restricción; la garantía real sigue siendo la de PostgreSQL.
 *
 * `outbox` es opcional: cuando se pasa un repositorio de outbox, cada operación recién
 * registrada también se encola allí (la repetición idempotente no encola dos veces), con la
 * misma forma que el adaptador PostgreSQL.
 */
export function crearRepositorioOrdenesMemoria({
  ordenesEnLiquidacion = new Set(),
  outbox = null,
} = {}) {
  const ordenes = new Map();
  const operaciones = [];
  const clavesOperacion = new Set();

  const clonarOrden = (valor) => valor && new OrdenCobro(structuredClone(valor));
  const clonarOperacion = (valor) => valor && new OperacionPago(structuredClone(valor));

  function buscarPorClave({ viajeId, reservaId, usuarioId, tipo }) {
    return [...ordenes.values()].find((orden) => {
      if (orden.usuarioId !== usuarioId || orden.tipo !== tipo) return false;
      if (viajeId && orden.viajeId === viajeId) return true;
      return Boolean(reservaId) && orden.reservaId === reservaId;
    }) ?? null;
  }

  function claveOperacion(operacion) {
    return `${operacion.ordenId}|${operacion.tipo}|${operacion.referencia}`;
  }

  function registrarSinAwait(operacion) {
    const clave = claveOperacion(operacion);
    if (clavesOperacion.has(clave)) {
      return {
        operacion: clonarOperacion(operaciones.find(
          (existente) => claveOperacion(existente) === clave,
        )),
        insertada: false,
      };
    }
    const guardada = clonarOperacion(operacion);
    operaciones.push(guardada);
    clavesOperacion.add(clave);
    return { operacion: clonarOperacion(guardada), insertada: true };
  }

  /** Contraparte del outbox del adaptador PostgreSQL: sólo la operación recién insertada. */
  async function emitirOutbox(operacion) {
    if (!outbox) {
      return;
    }
    await outbox.guardar(nuevoEventoOutbox({
      tipo: `tarifas.${operacion.tipo}`,
      agregadoId: operacion.ordenId,
      datos: operacion.aPublico(),
      creadoEn: operacion.ocurridoEn,
    }));
  }

  /** Ventana inclusiva en UTC: `desde` al inicio del día y `hasta` al inicio del siguiente. */
  function ventanaDe(desde, hasta) {
    return [
      Date.parse(`${desde}T00:00:00.000Z`),
      Date.parse(`${hasta}T00:00:00.000Z`) + 86_400_000,
    ];
  }

  function esLiquidable(orden, conductorUsuarioId, desdeMs, hastaMs) {
    if (!orden || orden.tipo !== 'viaje') return false;
    if (orden.conductorUsuarioId !== conductorUsuarioId) return false;
    if (!ESTADOS_ORDEN_LIQUIDABLES.includes(orden.estado)) return false;
    if (!orden.capturadoEn) return false;
    const capturadoEn = new Date(orden.capturadoEn).getTime();
    return capturadoEn >= desdeMs && capturadoEn < hastaMs;
  }

  /**
   * Órdenes candidatas de una liquidación (RF-7.8). Es la contraparte en memoria de la
   * consulta SQL del adaptador PostgreSQL y la usa `RepositorioLiquidaciones` en memoria: por
   * eso es sincrónica y no forma parte del puerto. Excluye las órdenes que ya están en alguna
   * liquidación.
   */
  function listarCandidatasLiquidacion({ conductorUsuarioId, desde, hasta }) {
    const [desdeMs, hastaMs] = ventanaDe(desde, hasta);
    return [...ordenes.values()]
      .filter((orden) => esLiquidable(orden, conductorUsuarioId, desdeMs, hastaMs) &&
        !ordenesEnLiquidacion.has(orden.id))
      .sort((a, b) => {
        const capturadoA = new Date(a.capturadoEn).getTime();
        const capturadoB = new Date(b.capturadoEn).getTime();
        if (capturadoA !== capturadoB) return capturadoA - capturadoB;
        return a.id.localeCompare(b.id);
      })
      .map(clonarOrden);
  }

  /**
   * Revalidación sincrónica de las líneas de una liquidación antes de escribirla: la orden debe
   * seguir siendo liquidable, conservar el mismo `reintegradoCentavos` con el que se calculó el
   * bruto y no estar ya incluida en otra liquidación. Reemplaza, sin `await` intermedio, al
   * `SELECT ... FOR UPDATE` + revalidación del adaptador PostgreSQL.
   */
  function verificarLineasLiquidacion({ conductorUsuarioId, desde, hasta, lineas }) {
    const [desdeMs, hastaMs] = ventanaDe(desde, hasta);
    for (const linea of lineas) {
      const orden = ordenes.get(linea.ordenId);
      if (!esLiquidable(orden, conductorUsuarioId, desdeMs, hastaMs)) return false;
      if (ordenesEnLiquidacion.has(orden.id)) return false;
      if ((orden.reintegradoCentavos ?? 0) !== (linea.reintegradoCentavos ?? 0)) return false;
      if (orden.importeCentavos !== linea.importeCentavos + (linea.reintegradoCentavos ?? 0)) {
        return false;
      }
      if (orden.moneda !== linea.moneda) return false;
    }
    return true;
  }

  return {
    async crearSiFalta(orden) {
      const existente = buscarPorClave(orden);
      if (existente) return clonarOrden(existente);

      const guardada = clonarOrden(orden);
      ordenes.set(guardada.id, guardada);
      return clonarOrden(guardada);
    },

    async buscarPorViajeYUsuario({ viajeId, usuarioId, tipo }) {
      return clonarOrden(buscarPorClave({ viajeId, usuarioId, tipo }));
    },

    async listarPorViaje({ viajeId }) {
      return [...ordenes.values()]
        .filter((orden) => orden.viajeId === viajeId)
        .sort((a, b) => {
          const creadoA = new Date(a.creadoEn).getTime();
          const creadoB = new Date(b.creadoEn).getTime();
          if (creadoA !== creadoB) return creadoA - creadoB;
          return a.id.localeCompare(b.id);
        })
        .map(clonarOrden);
    },

    async listarPorUsuario({ usuarioId, limite, desplazamiento = 0 }) {
      const porFecha = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
      const porIdDescendente = (a, b) => (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));
      const propias = [...ordenes.values()]
        .filter((orden) => orden.usuarioId === usuarioId)
        .sort((a, b) => porFecha(a, b) || porIdDescendente(a, b));

      return {
        ordenes: propias
          .slice(desplazamiento, desplazamiento + limite)
          .map(clonarOrden),
        total: propias.length,
      };
    },

    /**
     * Historial financiero administrativo (corte 4b). Misma semántica que el adaptador
     * PostgreSQL: filtros opcionales, ventana de fechas inclusiva en UTC, orden
     * `creadoEn DESC, id DESC` y `total` de todas las coincidencias. En memoria la ventana se
     * resuelve con `Date` y el desempate por `id` es explícito para que la paginación sea
     * estable; el motor usa `creado_en < ($hasta::date + interval '1 day')`.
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
      const desdeMs = desde === null ? null : Date.parse(`${desde}T00:00:00.000Z`);
      const hastaMs = hasta === null
        ? null
        : Date.parse(`${hasta}T00:00:00.000Z`) + 86_400_000;
      const porFecha = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
      const porIdDescendente = (a, b) => (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));

      const filtradas = [...ordenes.values()]
        .filter((orden) => {
          if (estado !== null && orden.estado !== estado) return false;
          if (tipo !== null && orden.tipo !== tipo) return false;
          if (usuarioId !== null && orden.usuarioId !== usuarioId) return false;
          if (viajeId !== null && orden.viajeId !== viajeId) return false;
          const creadoEn = new Date(orden.creadoEn).getTime();
          if (desdeMs !== null && creadoEn < desdeMs) return false;
          if (hastaMs !== null && creadoEn >= hastaMs) return false;
          return true;
        })
        .sort((a, b) => porFecha(a, b) || porIdDescendente(a, b));

      return {
        ordenes: filtradas
          .slice(desplazamiento, desplazamiento + limite)
          .map(clonarOrden),
        total: filtradas.length,
      };
    },

    async buscar(id) {
      return clonarOrden(ordenes.get(id));
    },

    // Contrapartes en memoria de las consultas de `RepositorioLiquidaciones`; no pertenecen al
    // puerto `RepositorioOrdenes` y sólo las usa el adaptador de liquidaciones.
    listarCandidatasLiquidacion,
    verificarLineasLiquidacion,

    async actualizar(orden, { desdeEstado = null, operaciones: nuevas = [] } = {}) {
      // Sección crítica sin `await`: otro pago no puede intercalarse entre la verificación
      // del estado y la escritura.
      const existente = ordenes.get(orden.id);
      if (!existente) return null;
      if (desdeEstado && existente.estado !== desdeEstado) return null;

      const actualizada = new OrdenCobro({
        ...existente,
        estado: orden.estado,
        comisionCentavos: orden.comisionCentavos ?? null,
        netoCentavos: orden.netoCentavos ?? null,
        reintegradoCentavos: orden.reintegradoCentavos ?? 0,
        metodoPagoId: orden.metodoPagoId ?? null,
        motivoEstado: orden.motivoEstado ?? null,
        actualizadoEn: orden.actualizadoEn,
        capturadoEn: orden.capturadoEn ?? null,
      });
      ordenes.set(actualizada.id, actualizada);

      const recienInsertadas = [];
      for (const operacion of nuevas) {
        const { insertada } = registrarSinAwait(operacion);
        if (insertada) {
          recienInsertadas.push(operacion);
        }
      }
      for (const operacion of recienInsertadas) {
        await emitirOutbox(operacion);
      }
      return clonarOrden(actualizada);
    },

    /**
     * Reintegro total o parcial (RF-7.5). Verifica estado y saldo y escribe el acumulado y la
     * operación sin `await` intermedio: el saldo que vio la verificación es el que se actualiza.
     */
    async reintegrar({
      ordenId, importeCentavos, motivo, actorUsuarioId, referencia, ahora,
    }) {
      const existente = ordenes.get(ordenId);
      if (!existente) return null;
      // Una orden ya liquidada no admite reintegro (RF-7.8). La comprobación es sincrónica con
      // la escritura, igual que el `FOR UPDATE` + lectura de `liquidacion_ordenes` del motor.
      if (ordenesEnLiquidacion.has(existente.id)) {
        throw new ErrorDeConflicto(
          'ORDEN_EN_LIQUIDACION',
          'La orden de cobro ya pertenece a una liquidación al conductor.',
        );
      }
      if (!ESTADOS_ORDEN_REINTEGRABLES.includes(existente.estado)) {
        return null;
      }
      if (!Number.isInteger(importeCentavos) || importeCentavos <= 0) return null;

      const reintegradoCentavos = (existente.reintegradoCentavos ?? 0) + importeCentavos;
      if (reintegradoCentavos > existente.importeCentavos) return null;

      const actualizada = new OrdenCobro({
        ...existente,
        reintegradoCentavos,
        estado:
          reintegradoCentavos === existente.importeCentavos
            ? ESTADO_ORDEN_REINTEGRADA_TOTAL
            : ESTADO_ORDEN_REINTEGRADA_PARCIAL,
        actualizadoEn: ahora,
      });
      ordenes.set(actualizada.id, actualizada);

      const { operacion } = registrarSinAwait(new OperacionPago({
        id: randomUUID(),
        ordenId: existente.id,
        tipo: TIPO_OPERACION_REINTEGRO,
        estado: ESTADO_OPERACION_REINTEGRADA,
        importeCentavos,
        moneda: existente.moneda,
        referencia,
        datos: { motivo },
        ocurridoEn: ahora,
        actorUsuarioId,
      }));
      await emitirOutbox(operacion);

      return { orden: clonarOrden(actualizada), operacion };
    },

    async registrarOperacion(operacion) {
      const { operacion: guardada, insertada } = registrarSinAwait(operacion);
      if (insertada) {
        await emitirOutbox(guardada);
      }
      return guardada;
    },

    async listarOperaciones(ordenId) {
      return operaciones
        .filter((operacion) => operacion.ordenId === ordenId)
        .sort((a, b) => {
          const ocurridoA = new Date(a.ocurridoEn).getTime();
          const ocurridoB = new Date(b.ocurridoEn).getTime();
          if (ocurridoA !== ocurridoB) return ocurridoA - ocurridoB;
          return a.id.localeCompare(b.id);
        })
        .map(clonarOperacion);
    },
  };
}
