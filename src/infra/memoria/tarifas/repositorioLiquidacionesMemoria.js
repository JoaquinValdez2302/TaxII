import { ErrorDeConflicto } from '../../../dominio/errores.js';
import {
  ESTADO_LIQUIDACION_LIQUIDADA, LineaLiquidacion, Liquidacion,
} from '../../../dominio/tarifas/modelos.js';

/**
 * Adaptador en memoria de `RepositorioLiquidaciones` (RF-7.8).
 *
 * Comparte con `RepositorioOrdenes` en memoria el `Set ordenesEnLiquidacion`, que emula el
 * `UNIQUE (orden_id)` de `tarifas.liquidacion_ordenes`: una orden sólo puede pertenecer a una
 * liquidación y, desde ese momento, el reintegro responde `ORDEN_EN_LIQUIDACION`. También le
 * pide las órdenes candidatas y la revalidación de líneas (`listarCandidatasLiquidacion`,
 * `verificarLineasLiquidacion`), porque en PostgreSQL ambas tablas viven en el mismo esquema y
 * se consultan en la misma transacción.
 *
 * La sección crítica de `crearSiFalta` no tiene `await`: entre la verificación de la clave, el
 * solapamiento y las órdenes y la escritura de la liquidación no puede intercalarse otra
 * llamada. Es la misma semántica que el advisory lock + `SELECT ... FOR UPDATE` del motor, pero
 * su garantía depende del hilo único de Node; `tests/integracion/tarifas-liquidaciones-pg.test.js`
 * prueba la real.
 */
export function crearRepositorioLiquidacionesMemoria({
  repositorioOrdenes,
  ordenesEnLiquidacion = new Set(),
} = {}) {
  if (!repositorioOrdenes) {
    throw new TypeError(
      'crearRepositorioLiquidacionesMemoria requiere el RepositorioOrdenes en memoria.',
    );
  }

  const liquidaciones = new Map();
  const lineasGuardadas = [];

  const clonarLiquidacion = (valor) => valor && new Liquidacion(structuredClone(valor));
  const clonarLinea = (valor) => valor && new LineaLiquidacion(structuredClone(valor));

  function lineasDe(liquidacionId) {
    return lineasGuardadas
      .filter((linea) => linea.liquidacionId === liquidacionId)
      .sort((a, b) => {
        const capturadoA = a.capturadoEn ? new Date(a.capturadoEn).getTime() : null;
        const capturadoB = b.capturadoEn ? new Date(b.capturadoEn).getTime() : null;
        if (capturadoA !== capturadoB) {
          if (capturadoA === null) return 1;
          if (capturadoB === null) return -1;
          return capturadoA - capturadoB;
        }
        return a.id.localeCompare(b.id);
      })
      .map(clonarLinea);
  }

  function buscarPorClaveSync({ conductorUsuarioId, desde, hasta }) {
    return [...liquidaciones.values()].find(
      (liquidacion) =>
        liquidacion.conductorUsuarioId === conductorUsuarioId &&
        liquidacion.desde === desde &&
        liquidacion.hasta === hasta,
    ) ?? null;
  }

  function periodoSuperpuesto({ conductorUsuarioId, desde, hasta }) {
    return [...liquidaciones.values()].some(
      (liquidacion) =>
        liquidacion.conductorUsuarioId === conductorUsuarioId &&
        liquidacion.desde <= hasta &&
        liquidacion.hasta >= desde,
    );
  }

  function ordenarParaListado(a, b) {
    if (a.desde !== b.desde) return a.desde < b.desde ? 1 : -1;
    const creadoA = new Date(a.creadoEn).getTime();
    const creadoB = new Date(b.creadoEn).getTime();
    if (creadoA !== creadoB) return creadoB - creadoA;
    return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
  }

  return {
    async listarLiquidables({ conductorUsuarioId, desde, hasta }) {
      const candidatas = repositorioOrdenes.listarCandidatasLiquidacion({
        conductorUsuarioId,
        desde,
        hasta,
      });
      return candidatas.filter((orden) => !ordenesEnLiquidacion.has(orden.id));
    },

    async crearSiFalta({ liquidacion, lineas }) {
      // Sección crítica sin `await`: verificación y escritura no se intercalan.
      const existente = buscarPorClaveSync(liquidacion);
      if (existente) {
        return {
          liquidacion: clonarLiquidacion(existente),
          lineas: lineasDe(existente.id),
          creada: false,
        };
      }

      if (periodoSuperpuesto(liquidacion)) {
        throw new ErrorDeConflicto(
          'PERIODO_SOLAPADO',
          'El conductor ya tiene una liquidación que se superpone con el período pedido.',
        );
      }

      const validas = repositorioOrdenes.verificarLineasLiquidacion({
        conductorUsuarioId: liquidacion.conductorUsuarioId,
        desde: liquidacion.desde,
        hasta: liquidacion.hasta,
        lineas,
      });
      if (!validas) {
        throw new ErrorDeConflicto(
          'LIQUIDACION_DESACTUALIZADA',
          'Las órdenes cambiaron desde que se calculó la liquidación. Intente nuevamente.',
        );
      }

      const guardada = clonarLiquidacion(liquidacion);
      liquidaciones.set(guardada.id, guardada);

      const guardadas = lineas.map((linea) => {
        const nueva = clonarLinea({ ...linea, liquidacionId: guardada.id });
        lineasGuardadas.push(nueva);
        ordenesEnLiquidacion.add(nueva.ordenId);
        return clonarLinea(nueva);
      });

      return {
        liquidacion: clonarLiquidacion(guardada),
        lineas: guardadas,
        creada: true,
      };
    },

    async buscar(id) {
      return clonarLiquidacion(liquidaciones.get(id));
    },

    async buscarPorClave({ conductorUsuarioId, desde, hasta }) {
      return clonarLiquidacion(buscarPorClaveSync({ conductorUsuarioId, desde, hasta }));
    },

    async buscarLiquidacionDeOrden(ordenId) {
      const linea = lineasGuardadas.find((registrada) => registrada.ordenId === ordenId);
      return linea ? clonarLiquidacion(liquidaciones.get(linea.liquidacionId)) : null;
    },

    async listarLineas(liquidacionId) {
      return lineasDe(liquidacionId);
    },

    async listarPorConductor({ conductorUsuarioId, limite, desplazamiento = 0 }) {
      const propias = [...liquidaciones.values()]
        .filter((liquidacion) => liquidacion.conductorUsuarioId === conductorUsuarioId)
        .sort(ordenarParaListado);

      return {
        liquidaciones: propias
          .slice(desplazamiento, desplazamiento + limite)
          .map(clonarLiquidacion),
        total: propias.length,
      };
    },

    async listarAdministracion({
      conductorUsuarioId = null,
      estado = null,
      desde = null,
      hasta = null,
      limite,
      desplazamiento = 0,
    }) {
      const desdeMs = desde === null ? null : Date.parse(`${desde}T00:00:00.000Z`);
      const hastaMs = hasta === null
        ? null
        : Date.parse(`${hasta}T00:00:00.000Z`) + 86_400_000;

      const filtradas = [...liquidaciones.values()]
        .filter((liquidacion) => {
          if (conductorUsuarioId !== null &&
            liquidacion.conductorUsuarioId !== conductorUsuarioId) return false;
          if (estado !== null && liquidacion.estado !== estado) return false;
          const creadoEn = new Date(liquidacion.creadoEn).getTime();
          if (desdeMs !== null && creadoEn < desdeMs) return false;
          if (hastaMs !== null && creadoEn >= hastaMs) return false;
          return true;
        })
        .sort(ordenarParaListado);

      return {
        liquidaciones: filtradas
          .slice(desplazamiento, desplazamiento + limite)
          .map(clonarLiquidacion),
        total: filtradas.length,
      };
    },

    async marcarLiquidada({ liquidacionId, referencia, actorUsuarioId, ahora }) {
      const existente = liquidaciones.get(liquidacionId);
      if (!existente) return null;
      if (existente.estado === ESTADO_LIQUIDACION_LIQUIDADA) {
        return clonarLiquidacion(existente);
      }

      const actualizada = new Liquidacion({
        ...existente,
        estado: ESTADO_LIQUIDACION_LIQUIDADA,
        referencia,
        liquidadaPor: actorUsuarioId,
        liquidadaEn: ahora,
        actualizadoEn: ahora,
      });
      liquidaciones.set(actualizada.id, actualizada);
      return clonarLiquidacion(actualizada);
    },
  };
}
