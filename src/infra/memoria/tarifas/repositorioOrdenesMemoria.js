import { randomUUID } from 'node:crypto';
import {
  ESTADO_OPERACION_REINTEGRADA, ESTADO_ORDEN_REINTEGRADA_PARCIAL,
  ESTADO_ORDEN_REINTEGRADA_TOTAL, ESTADOS_ORDEN_REINTEGRABLES, OperacionPago, OrdenCobro,
  TIPO_OPERACION_REINTEGRO,
} from '../../../dominio/tarifas/modelos.js';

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
 */
export function crearRepositorioOrdenesMemoria() {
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
      return clonarOperacion(operaciones.find(
        (existente) => claveOperacion(existente) === clave,
      ));
    }
    const guardada = clonarOperacion(operacion);
    operaciones.push(guardada);
    clavesOperacion.add(clave);
    return clonarOperacion(guardada);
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

      for (const operacion of nuevas) {
        registrarSinAwait(operacion);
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
      if (!existente || !ESTADOS_ORDEN_REINTEGRABLES.includes(existente.estado)) {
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

      const operacion = registrarSinAwait(new OperacionPago({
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

      return { orden: clonarOrden(actualizada), operacion };
    },

    async registrarOperacion(operacion) {
      return registrarSinAwait(operacion);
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
