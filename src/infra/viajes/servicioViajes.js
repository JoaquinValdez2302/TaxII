/**
 * Implementación real del puerto `ServicioViajes` que M2 y M3 consumen (contrato declarado
 * en `src/dominio/clientes/puertos.js`). Al cablear esto, el historial de viajes del cliente
 * (RF-2.5), la calificación del conductor (RF-2.6) y la calificación del cliente por parte
 * del conductor (RF-3.7) dejan de responder `503`, sin que M2 ni M3 cambien una línea.
 *
 * En los métodos que identifican a un conductor, `conductorId` es el **identificador de
 * usuario** del conductor, no el de su perfil de M3: es la forma en que M3 ya lo compara en
 * `calificarCliente`.
 *
 * Los historiales de cliente y de conductor comparten `aVistaDeViaje` (una sola proyección).
 * El del cliente conserva su cursor tolerante por compatibilidad de M2; el del conductor
 * recibe el desplazamiento ya validado por M3 y devuelve también el total para que M3 calcule
 * el `siguienteCursor` con las reglas comunes de paginación.
 */
import { ROLES } from '../../dominio/identidad/Usuario.js';

function aVistaDeViaje(viaje) {
  return {
    id: viaje.id,
    usuarioId: viaje.clienteUsuarioId,
    conductorId: viaje.conductorUsuarioId,
    estado: viaje.estado,
    origen: viaje.origen,
    destino: viaje.destino,
    estimacion: viaje.estimacion,
    recorrido: viaje.recorrido,
    capacidadPasajeros: viaje.capacidadPasajeros,
    creadoEn: viaje.creadoEn,
    finalizadoEn: viaje.finalizadoEn,
  };
}

export function crearServicioViajes({ repositorio, casos = null, busEventos = null, logger = null }) {
  return {
    /**
     * Seguimiento en vivo. M4 avisa que un conductor reportó posición y acá se decide si eso
     * le interesa a alguien: sin viaje activo no hay a quién avisarle y la llamada no hace
     * nada. Los suscriptores del viaje ya pasaron por `exigirAcceso` al suscribirse, así que
     * publicar en el bus de ese viaje no puede filtrarle la posición a un tercero.
     *
     * El evento se publica SIN `id`, y eso es la decisión central. Los eventos del SSE llevan
     * como `id` el número de secuencia del historial de transiciones, que es lo que alimenta
     * `Last-Event-ID`. Una posición no es una transición: no se persiste, no consume secuencia
     * y no debe reproducirse al reconectar, porque una posición vieja no sirve para nada. El
     * cliente que vuelve recibe la posición actual en el `snapshot`. Ver ADR 8, decisión 5.
     */
    async publicarPosicionDeConductor({ conductorUsuarioId, posicion }) {
      if (!busEventos) {
        return { publicado: false };
      }
      try {
        const viaje = await repositorio.buscarActivoDeConductor(conductorUsuarioId);
        if (!viaje) {
          return { publicado: false };
        }
        busEventos.publicar(viaje.id, {
          tipo: 'conductor_posicion',
          datos: { viajeId: viaje.id, conductorUsuarioId, posicion },
        });
        return { publicado: true, viajeId: viaje.id };
      } catch (error) {
        logger?.warn('no se pudo publicar la posición del conductor', {
          conductorUsuarioId, error: error.message,
        });
        return { publicado: false };
      }
    },

    async listarHistorialCliente({ usuarioId, limite = 20, cursor }) {
      const inicio = Number.parseInt(cursor ?? '0', 10);
      const desplazamiento = Number.isInteger(inicio) && inicio >= 0 ? inicio : 0;

      const { viajes, total } = await repositorio.listarPorCliente({
        clienteUsuarioId: usuarioId,
        limite,
        desplazamiento,
      });

      return {
        viajes: viajes.map(aVistaDeViaje),
        siguienteCursor:
          desplazamiento + limite < total ? String(desplazamiento + limite) : null,
      };
    },

    /**
     * Historial del conductor (M3). A diferencia de `listarHistorialCliente`, no interpreta
     * el cursor: M3 valida `limite` y `cursor` una sola vez con `paginacion.js` y pasa el
     * desplazamiento numérico. Se devuelve el total para que M3 decida `siguienteCursor`,
     * sin duplicar reglas de paginación en dos módulos.
     */
    async listarHistorialConductor({ conductorUsuarioId, limite = 20, desplazamiento = 0 }) {
      const { viajes, total } = await repositorio.listarPorConductor({
        conductorUsuarioId,
        limite,
        desplazamiento,
      });
      return { viajes: viajes.map(aVistaDeViaje), total };
    },

    async obtenerViajeParaCalificar({ viajeId }) {
      const viaje = await repositorio.buscar(viajeId);
      return viaje ? aVistaDeViaje(viaje) : null;
    },

    async obtenerParticipantesViaje({ viajeId }) {
      const viaje = await repositorio.buscar(viajeId);
      if (!viaje) {
        return null;
      }
      const acompanantes = await repositorio.listarPasajeros({ viajeId });
      return {
        estado: viaje.estado,
        conductorId: viaje.conductorUsuarioId,
        // Los acompañantes activos se suman al pasajero principal (VC-7, ADR 9).
        clienteUsuarioIds: [...new Set([
          viaje.clienteUsuarioId,
          ...acompanantes.map((pasajero) => pasajero.clienteUsuarioId),
        ])],
      };
    },

    /**
     * RF-8.3, ADR 13 (decisión 2). Emisión del token QR para iniciar el viaje, delegando la
     * autorización en el caso de dominio de M6: el `solicitanteUsuarioId` se presenta como
     * pasajero y el caso exige que sea el pasajero principal del viaje. El token en claro
     * sale una única vez, acá, hacia el solicitante. Cuando el destino aún no recibió los
     * casos (composición pendiente) devuelve `null`; los rechazos de dominio se propagan.
     */
    async emitirTokenQr({ viajeId, solicitanteUsuarioId }) {
      if (!casos) {
        return null;
      }
      return casos.emitirTokenQr({
        actor: { id: solicitanteUsuarioId, rol: ROLES.PASAJERO },
        viajeId,
      });
    },
  };
}

/**
 * Reenviador de destino mutable. Rompe el ciclo de cableado M3 → M6 → M3 descrito en el
 * ADR 8, decisión 6: `composicion.js` inyecta este proxy en M2 y M3 antes de construir M6,
 * y una vez construido reemplaza el destino. Ningún módulo de dominio conoce el ciclo.
 *
 * El reenvío es una lista explícita de métodos del puerto: así el proxy puede degradar con
 * elegancia los métodos opcionales (`publicarPosicionDeConductor` devuelve `{ publicado:
 * false }` cuando el destino inyectado no lo conoce, como los tests de M2 y M3). Un método
 * nuevo del puerto se agrega acá, no en la composición. Sólo `establecerDestino` es propio
 * del proxy.
 *
 * Cuando exista el bus de eventos de TP2, esta indirección desaparece.
 */
export function crearServicioViajesDiferido(destinoInicial) {
  let destino = destinoInicial;

  return {
    establecerDestino(nuevo) {
      destino = nuevo;
    },
    listarHistorialCliente: (datos) => destino.listarHistorialCliente(datos),
    listarHistorialConductor: (datos) => destino.listarHistorialConductor(datos),
    obtenerViajeParaCalificar: (datos) => destino.obtenerViajeParaCalificar(datos),
    obtenerParticipantesViaje: (datos) => destino.obtenerParticipantesViaje(datos),
    emitirTokenQr: (datos) => destino.emitirTokenQr(datos),
    // Opcional a propósito: los tests de M2 y M3 inyectan su propio `servicioViajes`, que no
    // tiene por qué conocer el seguimiento en vivo. Sin destino, no se publica y listo.
    publicarPosicionDeConductor: (datos) => (
      destino.publicarPosicionDeConductor
        ? destino.publicarPosicionDeConductor(datos)
        : { publicado: false }
    ),
  };
}
