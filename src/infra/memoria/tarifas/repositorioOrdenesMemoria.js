import { OperacionPago, OrdenCobro } from '../../../dominio/tarifas/modelos.js';

/**
 * Adaptador en memoria de `RepositorioOrdenes`. Reproduce la semántica del adaptador
 * PostgreSQL: una orden por `(viajeId, usuarioId, tipo)` (o reserva), actualización
 * condicional por estado, historial append-only e idempotencia por
 * `(ordenId, tipo, referencia)`.
 *
 * La comprobación y la escritura no tienen `await` intermedio, así que en el modelo de
 * concurrencia de Node son atómicas, igual que el `UPDATE ... WHERE estado = $n` y los
 * índices únicos del motor. Las garantías reales del índice y de la transacción se prueban
 * en `tests/integracion/tarifas-ordenes-pg.test.js`.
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
