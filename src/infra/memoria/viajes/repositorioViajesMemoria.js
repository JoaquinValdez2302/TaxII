import { randomUUID } from 'node:crypto';
import {
  ESTADOS_VIAJE_ACTIVOS, PasajeroViaje, TRANSICIONES, TransicionViaje, Viaje,
} from '../../../dominio/viajes/modelos.js';
import { nuevoEventoOutbox } from '../../mensajeria/eventoOutbox.js';

/**
 * Adaptador en memoria. Las transiciones se resuelven en un bloque síncrono sin `await`
 * intermedio: en el modelo de concurrencia de Node.js eso las hace atómicas, igual que el
 * `UPDATE` condicional del adaptador PostgreSQL.
 *
 * El código de inicio y el token QR se guardan hasheados, en mapas aparte del viaje, para
 * que ninguna lectura del viaje pueda arrastrarlos por descuido (ADR 8 y ADR 13).
 *
 * `outbox` es opcional: cuando se pasa el repositorio de outbox compartido, cada transición
 * registrada encola su evento para que el relay lo entregue al consumidor M8 (ADR 12).
 */
export function crearRepositorioViajesMemoria({ outbox = null } = {}) {
  const viajes = new Map();
  const pasajeros = new Map();
  const codigos = new Map();
  const qrTokens = new Map();
  const transiciones = [];
  const secuencias = new Map();

  const clonar = (viaje) => new Viaje({ ...viaje });
  const clonarPasajero = (pasajero) => pasajero && new PasajeroViaje(structuredClone(pasajero));

  function pasajerosDelViaje(viajeId) {
    return [...pasajeros.values()]
      .filter((pasajero) => pasajero.viajeId === viajeId)
      .sort((a, b) => a.incorporadoEn - b.incorporadoEn);
  }

  function activosDelViaje(viajeId) {
    return pasajerosDelViaje(viajeId).filter((pasajero) => pasajero.estado === 'activo');
  }

  function activoDe(campo, usuarioId) {
    return [...viajes.values()].find(
      (viaje) => viaje[campo] === usuarioId && ESTADOS_VIAJE_ACTIVOS.includes(viaje.estado),
    ) ?? null;
  }

  function clienteEnViajeActivo(clienteUsuarioId) {
    return activoDe('clienteUsuarioId', clienteUsuarioId) ?? [...viajes.values()].find(
      (viaje) => ESTADOS_VIAJE_ACTIVOS.includes(viaje.estado) &&
        activosDelViaje(viaje.id).some((pasajero) => pasajero.clienteUsuarioId === clienteUsuarioId),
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
      const viaje = clienteEnViajeActivo(clienteUsuarioId);
      return viaje ? clonar(viaje) : null;
    },

    async buscarActivoDeConductor(conductorUsuarioId) {
      const viaje = activoDe('conductorUsuarioId', conductorUsuarioId);
      return viaje ? clonar(viaje) : null;
    },

    async listarPorCliente({ clienteUsuarioId, limite, desplazamiento = 0 }) {
      const propios = [...viajes.values()]
        .filter((viaje) => viaje.clienteUsuarioId === clienteUsuarioId ||
          pasajerosDelViaje(viaje.id).some((pasajero) => pasajero.clienteUsuarioId === clienteUsuarioId))
        .sort((a, b) => b.creadoEn - a.creadoEn);
      return {
        viajes: propios.slice(desplazamiento, desplazamiento + limite).map(clonar),
        total: propios.length,
      };
    },

    /**
     * Historial del conductor: replica el filtro, el orden y el conteo del adaptador
     * PostgreSQL. El desempate por `id` descendente mantiene estable el cursor-desplazamiento
     * y `total` se calcula antes de recortar la página.
     */
    async listarPorConductor({ conductorUsuarioId, limite, desplazamiento = 0 }) {
      const porFecha = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
      const porIdDescendente = (a, b) => (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));
      const propios = [...viajes.values()]
        .filter((viaje) => viaje.conductorUsuarioId === conductorUsuarioId)
        .sort((a, b) => porFecha(a, b) || porIdDescendente(a, b));

      return {
        viajes: propios.slice(desplazamiento, desplazamiento + limite).map(clonar),
        total: propios.length,
      };
    },

    /**
     * Panel de operación (GET /operador/viajes): replica el filtro, el orden y el conteo del
     * adaptador PostgreSQL. `estados` nulo significa «sin filtro» (`todos`) y
     * `clienteUsuarioId` incluye al pasajero principal y a los acompañantes, igual que
     * `listarPorCliente`. El desempate por `id` descendente mantiene estable el cursor-
     * desplazamiento, y `total` se calcula antes de recortar la página.
     */
    async listarOperacion({
      estados = null, conductorUsuarioId = null, clienteUsuarioId = null,
      limite, desplazamiento,
    }) {
      const porFecha = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
      const porIdDescendente = (a, b) => (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));

      const filtrados = [...viajes.values()]
        .filter((viaje) => !estados || estados.includes(viaje.estado))
        .filter((viaje) => !conductorUsuarioId || viaje.conductorUsuarioId === conductorUsuarioId)
        .filter((viaje) => !clienteUsuarioId ||
          viaje.clienteUsuarioId === clienteUsuarioId ||
          pasajerosDelViaje(viaje.id).some(
            (pasajero) => pasajero.clienteUsuarioId === clienteUsuarioId,
          ))
        .sort((a, b) => porFecha(a, b) || porIdDescendente(a, b));

      return {
        viajes: filtrados.slice(desplazamiento, desplazamiento + limite).map(clonar),
        total: filtrados.length,
      };
    },

    async listarPasajerosActivos({ viajeId }) {
      return activosDelViaje(viajeId).map(clonarPasajero);
    },

    async listarPasajeros({ viajeId }) {
      return pasajerosDelViaje(viajeId).map(clonarPasajero);
    },

    async esPasajeroActivo({ viajeId, clienteUsuarioId }) {
      return activosDelViaje(viajeId)
        .some((pasajero) => pasajero.clienteUsuarioId === clienteUsuarioId);
    },

    async esPasajero({ viajeId, clienteUsuarioId }) {
      return pasajerosDelViaje(viajeId)
        .some((pasajero) => pasajero.clienteUsuarioId === clienteUsuarioId);
    },

    /**
     * Sección crítica sin `await` intermedio: la verificación de estado, capacidad y viaje
     * activo no se puede intercalar con otra incorporación (Q-4 y Q-5 en memoria).
     */
    async incorporarPasajero({ viajeId, pasajero, capacidadMaxima }) {
      const viaje = viajes.get(viajeId);
      if (!viaje) return { pasajero: null, motivo: 'no_encontrado' };
      if (!['asignado', 'arribado'].includes(viaje.estado)) {
        return { pasajero: null, motivo: 'estado_no_permitido' };
      }

      const activos = activosDelViaje(viajeId);
      if (1 + activos.length >= capacidadMaxima) {
        return { pasajero: null, motivo: 'sin_capacidad' };
      }
      if (viaje.clienteUsuarioId === pasajero.clienteUsuarioId ||
        activos.some((existente) => existente.clienteUsuarioId === pasajero.clienteUsuarioId)) {
        return { pasajero: null, motivo: 'ya_es_pasajero' };
      }
      if (clienteEnViajeActivo(pasajero.clienteUsuarioId)) {
        return { pasajero: null, motivo: 'cliente_ocupado' };
      }

      pasajeros.set(pasajero.id, pasajero);
      return { pasajero: clonarPasajero(pasajero), motivo: null };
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

      // Un viaje terminal no puede seguir reteniendo acompañantes activos: el índice único
      // parcial les impediría incorporarse a otro viaje (ADR 9, decisión 5).
      if (['finalizado', 'cancelado'].includes(estadoNuevo)) {
        for (const [pasajeroId, pasajero] of pasajeros) {
          if (pasajero.viajeId === viajeId && pasajero.estado === 'activo') {
            pasajeros.set(pasajeroId, new PasajeroViaje({
              ...pasajero,
              estado: estadoNuevo === 'finalizado' ? 'finalizado' : 'cancelado',
              actualizadoEn: ahora,
            }));
          }
        }
      }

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

    /**
     * Emisión de un token QR (RF-8.3, ADR 13, decisión 2). Paridad con el adaptador
     * PostgreSQL: la invalidación del token vigente y la inserción del nuevo ocurren en la
     * misma sección crítica, sin `await` intermedio, de modo que siempre queda a lo sumo un
     * token vigente por viaje (la invariante del índice único parcial).
     */
    async guardarTokenQr({ viajeId, tokenHash, emitidoEn, expiraEn, creadoPor }) {
      if (!viajes.get(viajeId)) {
        return null;
      }
      for (const [id, token] of qrTokens) {
        if (token.viajeId === viajeId && token.consumidoEn === null) {
          qrTokens.set(id, { ...token, consumidoEn: emitidoEn });
        }
      }
      const id = randomUUID();
      const token = {
        id, viajeId, tokenHash, emitidoEn, expiraEn, consumidoEn: null, creadoPor,
      };
      qrTokens.set(id, token);
      return { id, viajeId, expiraEn };
    },

    async consumirTokenQr({ viajeId, tokenHash, ahora }) {
      // Sección crítica sin `await`: el consumo es de un solo uso, igual que el
      // `UPDATE ... RETURNING` condicional del adaptador PostgreSQL.
      for (const [id, token] of qrTokens) {
        if (token.viajeId === viajeId && token.tokenHash === tokenHash &&
            token.consumidoEn === null && new Date(token.expiraEn).getTime() > ahora.getTime()) {
          qrTokens.set(id, { ...token, consumidoEn: ahora });
          return true;
        }
      }
      return false;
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
      if (outbox) {
        await outbox.guardar(nuevoEventoOutbox({
          tipo: `viajes.${registrada.tipo}`,
          agregadoId: registrada.viajeId,
          datos: registrada.aEvento().datos,
          creadoEn: registrada.creadoEn,
        }));
      }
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
