import { randomUUID } from 'node:crypto';
import {
  Comprobante, IntentoNotificacion, Notificacion, QrVerificacion, Ticket,
} from '../../../dominio/notificaciones/modelos.js';

/**
 * Repositorios de M8 en memoria, con la misma forma que el adaptador PostgreSQL
 * (`crearRepositoriosNotificacionesPg`): una fábrica única devuelve las cinco familias
 * `{ notificaciones, eventosProcesados, comprobantes, qrs, tickets }`.
 *
 * Reproduce las mismas invariantes (unicidad de claves de negocio, número de intento
 * monótono, transición condicional de tickets). La atomicidad de Node alcanza para las
 * secciones críticas en un solo hilo, pero la garantía real del motor (índices únicos y
 * `UPDATE ... WHERE estado = ...`) se prueba en `tests/integracion/notificaciones-pg.test.js`.
 */
export function crearRepositoriosNotificacionesMemoria() {
  const notificacionesPorId = new Map();
  const notificacionesPorClave = new Set();
  const intentosPorNotificacion = new Map();
  const eventosProcesados = new Set();
  const comprobantesPorId = new Map();
  const comprobantesPorClave = new Set();
  const pdfsPorComprobante = new Map();
  const qrsPorId = new Map();
  const ticketsPorId = new Map();
  const historialPorTicket = new Map();

  const claveNotificacion = (n) => `${n.eventoId}:${n.destinatarioUsuarioId}:${n.tipo}`;

  function copiarNotificacion(notificacion) {
    return new Notificacion({ ...notificacion });
  }

  function compararCreadoDescendente(a, b) {
    const porFecha = new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
    return porFecha || (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));
  }

  return {
    notificaciones: {
      async guardarNotificacion(notificacion) {
        const clave = claveNotificacion(notificacion);
        if (notificacionesPorClave.has(clave)) {
          return null;
        }
        notificacionesPorClave.add(clave);
        const guardada = copiarNotificacion(notificacion);
        notificacionesPorId.set(notificacion.id, guardada);
        return copiarNotificacion(guardada);
      },

      async obtenerNotificacion(id) {
        const guardada = notificacionesPorId.get(id);
        return guardada ? copiarNotificacion(guardada) : null;
      },

      async listarNotificaciones({ destinatarioUsuarioId, limite, antesDe = null }) {
        const instanteAntes = antesDe ? new Date(antesDe).getTime() : null;
        return [...notificacionesPorId.values()]
          .filter((n) => n.destinatarioUsuarioId === destinatarioUsuarioId)
          .filter((n) => instanteAntes === null || new Date(n.creadoEn).getTime() < instanteAntes)
          .sort(compararCreadoDescendente)
          .slice(0, limite)
          .map(copiarNotificacion);
      },

      async registrarIntento({ notificacionId, estado, errorCodigo, creadoEn }) {
        const existentes = intentosPorNotificacion.get(notificacionId) ?? [];
        const numero = existentes.reduce((maximo, intento) => Math.max(maximo, intento.numero), 0) + 1;
        const intento = new IntentoNotificacion({
          id: randomUUID(),
          notificacionId,
          numero,
          estado,
          errorCodigo: errorCodigo ?? null,
          creadoEn,
        });
        existentes.push(intento);
        intentosPorNotificacion.set(notificacionId, existentes);
        return new IntentoNotificacion({ ...intento });
      },

      async listarIntentos({ notificacionId }) {
        return [...(intentosPorNotificacion.get(notificacionId) ?? [])]
          .sort((a, b) => a.numero - b.numero)
          .map((intento) => new IntentoNotificacion({ ...intento }));
      },

      async marcarEnviada({ notificacionId, enviadoEn, actualizadoEn }) {
        const guardada = notificacionesPorId.get(notificacionId);
        if (!guardada) return null;
        const actualizada = copiarNotificacion({
          ...guardada, estado: 'enviada', enviadoEn, actualizadoEn,
        });
        notificacionesPorId.set(notificacionId, actualizada);
        return copiarNotificacion(actualizada);
      },
      async marcarFallida({ notificacionId, actualizadoEn }) {
        const guardada = notificacionesPorId.get(notificacionId);
        if (!guardada) return null;
        const actualizada = copiarNotificacion({
          ...guardada, estado: 'fallida', reintentos: guardada.reintentos + 1, actualizadoEn,
        });
        notificacionesPorId.set(notificacionId, actualizada);
        return copiarNotificacion(actualizada);
      },

      async listarParaReintentar({ ahora, baseMs, maximo, limite }) {
        const instante = new Date(ahora).getTime();
        return [...notificacionesPorId.values()]
          .filter((n) => n.estado === 'fallida' && n.reintentos < maximo)
          .filter((n) => {
            const demora = baseMs * (2 ** n.reintentos);
            return new Date(n.actualizadoEn).getTime() + demora <= instante;
          })
          .sort((a, b) => {
            const porFecha = new Date(a.actualizadoEn).getTime() - new Date(b.actualizadoEn).getTime();
            return porFecha || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0));
          })
          .slice(0, limite)
          .map(copiarNotificacion);
      },
    },

    eventosProcesados: {
      async marcarProcesado({ eventoId }) {
        if (eventosProcesados.has(eventoId)) {
          return false;
        }
        eventosProcesados.add(eventoId);
        return true;
      },

      async estaProcesado(eventoId) {
        return eventosProcesados.has(eventoId);
      },
    },

    comprobantes: {
      async guardarComprobante({
        id, referenciaTipo, referenciaId, usuarioId, pdfBytes, hashPdf, creadoEn,
      }) {
        const clave = `${referenciaTipo}:${referenciaId}:${usuarioId}`;
        if (comprobantesPorClave.has(clave)) {
          return null;
        }
        comprobantesPorClave.add(clave);
        const comprobante = new Comprobante({
          id, referenciaTipo, referenciaId, usuarioId, hashPdf, creadoEn,
        });
        comprobantesPorId.set(id, comprobante);
        pdfsPorComprobante.set(id, Buffer.from(pdfBytes));
        return new Comprobante({ ...comprobante });
      },

      async buscarPorReferencia({ referenciaTipo, referenciaId, usuarioId }) {
        const comprobante = [...comprobantesPorId.values()].find(
          (c) => c.referenciaTipo === referenciaTipo &&
            c.referenciaId === referenciaId &&
            c.usuarioId === usuarioId,
        );
        return comprobante ? new Comprobante({ ...comprobante }) : null;
      },

      async obtenerComprobante(id) {
        const comprobante = comprobantesPorId.get(id);
        return comprobante ? new Comprobante({ ...comprobante }) : null;
      },

      async listarComprobantes({ usuarioId, limite }) {
        return [...comprobantesPorId.values()]
          .filter((c) => c.usuarioId === usuarioId)
          .sort(compararCreadoDescendente)
          .slice(0, limite)
          .map((c) => new Comprobante({ ...c }));
      },

      async obtenerPdf(comprobanteId) {
        const pdf = pdfsPorComprobante.get(comprobanteId);
        return pdf ? Buffer.from(pdf) : null;
      },
    },

    qrs: {
      async guardarQr(qr) {
        const guardado = new QrVerificacion({ ...qr });
        qrsPorId.set(qr.id, guardado);
        return new QrVerificacion({ ...guardado });
      },

      /** Ayuda para las pruebas: todas las emisiones guardadas, en orden de inserción. */
      listar() {
        return [...qrsPorId.values()].map((qr) => new QrVerificacion({ ...qr }));
      },
    },

    tickets: {
      async guardarTicket(ticket) {
        const guardado = new Ticket({ ...ticket });
        ticketsPorId.set(ticket.id, guardado);
        return new Ticket({ ...guardado });
      },

      async obtenerTicket(id) {
        const ticket = ticketsPorId.get(id);
        return ticket ? new Ticket({ ...ticket }) : null;
      },

      async listarTickets({ usuarioId = null, limite }) {
        return [...ticketsPorId.values()]
          .filter((t) => usuarioId === null || t.creadoPorUsuarioId === usuarioId)
          .sort(compararCreadoDescendente)
          .slice(0, limite)
          .map((t) => new Ticket({ ...t }));
      },

      async actualizarEstado({
        ticketId, estadoEsperado, estadoNuevo, asignadoAUsuarioId = null, cerradoEn = null,
        actualizadoEn,
      }) {
        const ticket = ticketsPorId.get(ticketId);
        if (!ticket || ticket.estado !== estadoEsperado) {
          return null;
        }
        const actualizado = new Ticket({
          ...ticket,
          estado: estadoNuevo,
          asignadoAUsuarioId: asignadoAUsuarioId ?? ticket.asignadoAUsuarioId,
          cerradoEn: cerradoEn ?? ticket.cerradoEn,
          actualizadoEn,
        });
        ticketsPorId.set(ticketId, actualizado);
        return new Ticket({ ...actualizado });
      },

      async guardarHistorial({ ticketId, estadoAnterior, estadoNuevo, actorUsuarioId, creadoEn }) {
        const historial = historialPorTicket.get(ticketId) ?? [];
        historial.push({
          id: randomUUID(),
          ticketId,
          estadoAnterior,
          estadoNuevo,
          actorUsuarioId: actorUsuarioId ?? null,
          creadoEn,
        });
        historialPorTicket.set(ticketId, historial);
      },

      /** Ayuda para las pruebas: historial de un ticket, en orden de creación. */
      listarHistorial(ticketId) {
        return (historialPorTicket.get(ticketId) ?? []).map((fila) => ({ ...fila }));
      },
    },
  };
}
