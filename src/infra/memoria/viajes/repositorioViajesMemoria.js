import {
  ESTADOS_VIAJE_ACTIVOS, TRANSICIONES, TransicionViaje, Viaje,
} from '../../../dominio/viajes/modelos.js';

/**
 * Adaptador en memoria. Las transiciones se resuelven en un bloque síncrono sin `await`
 * intermedio: en el modelo de concurrencia de Node.js eso las hace atómicas, igual que el
 * `UPDATE` condicional del adaptador PostgreSQL.
 *
 * El código de inicio se guarda hasheado, en un mapa aparte del viaje, para que ninguna
 * lectura del viaje pueda arrastrarlo por descuido (ADR 8).
 */
export function crearRepositorioViajesMemoria() {
  const viajes = new Map();
  const codigos = new Map();
  const transiciones = [];
  const secuencias = new Map();

  const clonar = (viaje) => new Viaje({ ...viaje });

  function activoDe(campo, usuarioId) {
    return [...viajes.values()].find(
      (viaje) => viaje[campo] === usuarioId && ESTADOS_VIAJE_ACTIVOS.includes(viaje.estado),
    ) ?? null;
  }

  return {
    async crear(viaje) {
      const duplicado = [...viajes.values()].some(
        (existente) => existente.solicitudId === viaje.solicitudId,
      );
      if (duplicado) {
        return null;
      }
      viajes.set(viaje.id, viaje);
      return clonar(viaje);
    },

    async buscar(id) {
      const viaje = viajes.get(id);
      return viaje ? clonar(viaje) : null;
    },

    async buscarPorSolicitud(solicitudId) {
      const viaje = [...viajes.values()].find(
        (candidato) => candidato.solicitudId === solicitudId,
      );
      return viaje ? clonar(viaje) : null;
    },

    async buscarActivoDeCliente(clienteUsuarioId) {
      const viaje = activoDe('clienteUsuarioId', clienteUsuarioId);
      return viaje ? clonar(viaje) : null;
    },

    async buscarActivoDeConductor(conductorUsuarioId) {
      const viaje = activoDe('conductorUsuarioId', conductorUsuarioId);
      return viaje ? clonar(viaje) : null;
    },

    async listarPorCliente({ clienteUsuarioId, limite, desplazamiento = 0 }) {
      const propios = [...viajes.values()]
        .filter((viaje) => viaje.clienteUsuarioId === clienteUsuarioId)
        .sort((a, b) => b.creadoEn - a.creadoEn);
      return {
        viajes: propios.slice(desplazamiento, desplazamiento + limite).map(clonar),
        total: propios.length,
      };
    },

    async listarPorConductor({ conductorUsuarioId, limite }) {
      return [...viajes.values()]
        .filter((viaje) => viaje.conductorUsuarioId === conductorUsuarioId)
        .sort((a, b) => b.creadoEn - a.creadoEn)
        .slice(0, limite)
        .map(clonar);
    },

    async aplicarTransicion({ viajeId, transicion, estadoNuevo, campos, ahora }) {
      // Sección crítica: la verificación y la escritura no se separan con un `await`.
      const viaje = viajes.get(viajeId);
      if (!viaje || !TRANSICIONES[transicion].desde.includes(viaje.estado)) {
        return null;
      }
      const actualizado = new Viaje({
        ...viaje,
        ...campos,
        estado: estadoNuevo,
        actualizadoEn: ahora,
      });
      viajes.set(viajeId, actualizado);
      return clonar(actualizado);
    },

    async emitirCodigo({ viajeId, codigoHash, ahora }) {
      const viaje = viajes.get(viajeId);
      if (!viaje) {
        return null;
      }
      codigos.set(viajeId, codigoHash);
      const actualizado = new Viaje({
        ...viaje,
        codigoEmitido: true,
        intentosCodigo: 0,
        inicioBloqueado: false,
        actualizadoEn: ahora,
      });
      viajes.set(viajeId, actualizado);
      return clonar(actualizado);
    },

    async verificarCodigo({ viajeId, codigo, intentosMaximos, ahora }) {
      // Sección crítica: el contador de intentos no puede perder incrementos.
      const viaje = viajes.get(viajeId);
      const esperado = codigos.get(viajeId);
      if (!viaje || !esperado) {
        return { coincide: false, intentos: viaje?.intentosCodigo ?? 0, bloqueado: false };
      }
      if (esperado === codigo) {
        codigos.delete(viajeId);
        return { coincide: true, intentos: viaje.intentosCodigo, bloqueado: false };
      }
      const intentos = viaje.intentosCodigo + 1;
      const bloqueado = intentos >= intentosMaximos;
      viajes.set(viajeId, new Viaje({
        ...viaje,
        intentosCodigo: intentos,
        inicioBloqueado: bloqueado,
        actualizadoEn: ahora,
      }));
      return { coincide: false, intentos, bloqueado };
    },

    async registrarTransicion(transicion) {
      const secuencia = (secuencias.get(transicion.viajeId) ?? 0) + 1;
      secuencias.set(transicion.viajeId, secuencia);
      const registrada = new TransicionViaje({ ...transicion, secuencia });
      transiciones.push(registrada);
      return registrada;
    },

    async listarTransiciones({ viajeId, desdeSecuencia }) {
      const minima = Number.isInteger(desdeSecuencia) ? desdeSecuencia : -1;
      return transiciones
        .filter((transicion) => transicion.viajeId === viajeId && transicion.secuencia > minima)
        .sort((a, b) => a.secuencia - b.secuencia)
        .map((transicion) => new TransicionViaje({ ...transicion }));
    },
  };
}
