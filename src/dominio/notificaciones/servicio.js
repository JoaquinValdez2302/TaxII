import { randomUUID } from 'node:crypto';
import { ErrorDeAutorizacion, ErrorDeValidacion } from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import { limiteDePagina } from '../paginacion.js';
import {
  ErrorComprobanteAjeno, ErrorComprobanteNoDisponible, ErrorDestinatarioSinContacto,
  ErrorNotificacionAjena, ErrorNotificacionNoEncontrada, ErrorNotificacionNoReenviable,
  ErrorQrNoDisponible, ErrorTicketAjeno, ErrorTicketNoEncontrado,
  ErrorTransicionTicketNoPermitida,
} from './errores.js';
import {
  MOTIVOS_TICKET, Notificacion, QrVerificacion, Ticket,
  TIPOS_REFERENCIA_TICKET, TRANSICIONES_TICKET,
  transicionTicketPermitida,
} from './modelos.js';

const REINTENTOS_MAXIMOS_POR_OMISION = 5;
const REINTENTO_BASE_MS_POR_OMISION = 60_000;
const LOTE_POR_OMISION = 100;
const MAXIMO_DESCRIPCION_TICKET = 1000;

/**
 * Plan de cada evento del outbox (ADR 12/13). La clave es el `tipo` completo publicado por
 * el relay (`{modulo}.{tipo}`). `destinatarios` declara a quién se notifica con qué tipo, y
 * `comprobante` el comprobante que acompaña al evento, si corresponde.
 */
const PLANES_EVENTO = Object.freeze({
  'viajes.viaje_creado': { destinatarios: [{ tipo: 'VIAJE_CREADO', quien: 'cliente' }] },
  'viajes.conductor_arribo': { destinatarios: [{ tipo: 'CONDUCTOR_ARRIBO', quien: 'cliente' }] },
  'viajes.viaje_iniciado': { destinatarios: [{ tipo: 'VIAJE_INICIADO', quien: 'cliente' }] },
  'viajes.viaje_finalizado': {
    destinatarios: [
      { tipo: 'VIAJE_FINALIZADO', quien: 'cliente' },
      { tipo: 'VIAJE_FINALIZADO', quien: 'conductor' },
    ],
    comprobante: 'VIAJE',
  },
  'viajes.viaje_cancelado': { destinatarios: [{ tipo: 'VIAJE_CANCELADO', quien: 'cliente' }] },
  'despacho.solicitud_asignada': {
    destinatarios: [{ tipo: 'CONDUCTOR_ASIGNADO', quien: 'cliente' }],
  },
  'tarifas.captura': {
    destinatarios: [{ tipo: 'PAGO_CAPTURADO', quien: 'orden' }],
    comprobante: 'PAGO',
  },
  'tarifas.rechazo': { destinatarios: [{ tipo: 'PAGO_RECHAZADO', quien: 'orden' }] },
  'tarifas.reintegro': {
    destinatarios: [{ tipo: 'REINTEGRO_EMITIDO', quien: 'orden' }],
    comprobante: 'REINTEGRO',
  },
});

/** Texto de las notificaciones. Vive como dato, igual que los estados. */
const TEXTOS = Object.freeze({
  VIAJE_CREADO: {
    asunto: 'Tu viaje fue creado',
    cuerpo: 'Tu viaje fue creado y el conductor asignado va en camino.',
  },
  CONDUCTOR_ASIGNADO: {
    asunto: 'Conductor asignado',
    cuerpo: 'Un conductor aceptó tu solicitud y va en camino al punto de retiro.',
  },
  CONDUCTOR_ARRIBO: {
    asunto: 'Tu conductor llegó',
    cuerpo: 'Tu conductor ya llegó al punto de retiro.',
  },
  VIAJE_INICIADO: {
    asunto: 'Tu viaje comenzó',
    cuerpo: 'Tu viaje está en curso.',
  },
  VIAJE_FINALIZADO: {
    asunto: 'Tu viaje finalizó',
    cuerpo: 'Tu viaje finalizó. Gracias por viajar con TaxII.',
  },
  VIAJE_CANCELADO: {
    asunto: 'Tu viaje fue cancelado',
    cuerpo: 'Tu viaje fue cancelado.',
  },
  PAGO_CAPTURADO: {
    asunto: 'Pago capturado',
    cuerpo: 'Tu pago fue capturado correctamente.',
  },
  PAGO_RECHAZADO: {
    asunto: 'Pago rechazado',
    cuerpo: 'Tu pago fue rechazado. Revisá tu método de pago.',
  },
  REINTEGRO_EMITIDO: {
    asunto: 'Reintegro emitido',
    cuerpo: 'Se emitió un reintegro a tu favor.',
  },
  COMPROBANTE: {
    asunto: 'Comprobante disponible',
    cuerpo: 'Tu comprobante está disponible en la aplicación.',
  },
});

function esPersonal(actor) {
  return [ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor?.rol);
}

function participanteDelViaje(participantes, usuarioId) {
  if (!participantes || !usuarioId) return false;
  return participantes.clienteUsuarioId === usuarioId ||
    participantes.conductorUsuarioId === usuarioId ||
    (participantes.clienteUsuarioIds ?? []).includes(usuarioId);
}

/**
 * Casos de uso del módulo de notificaciones (M8, ADR 13).
 *
 * `servicioTarifas` es opcional (puerto `ServicioTarifasConsulta`): sin él, los eventos de
 * pago sólo notifican cuando `datos` ya trae `usuarioId`. `configuracion` ajusta el reintento
 * automático; los valores por omisión son `reintentosMaximos: 5`, `reintentoBaseMs: 60000` y
 * `lote: 100`.
 */
export function crearServicioNotificaciones({
  repositorios,
  notificador,
  generadorComprobante,
  proveedorQr,
  servicioContactos,
  servicioQrViajes,
  servicioViajesConsulta,
  servicioTarifas = null,
  reloj,
  configuracion = {},
  logger = { warn: () => {} },
}) {
  const ahora = () => reloj.ahora();
  const reintentosMaximos = configuracion.reintentosMaximos ?? REINTENTOS_MAXIMOS_POR_OMISION;
  const reintentoBaseMs = configuracion.reintentoBaseMs ?? REINTENTO_BASE_MS_POR_OMISION;
  const lote = configuracion.lote ?? LOTE_POR_OMISION;

  /** Un envío es: registrar el intento y actualizar el estado. Devuelve la notificación vigente. */
  async function intentarEnvio({ notificacion, contacto, referencia }) {
    const { asunto, cuerpo } = TEXTOS[notificacion.tipo] ?? TEXTOS.COMPROBANTE;
    const resultado = await notificador.enviar({
      destinatario: {
        usuarioId: contacto.usuarioId,
        email: contacto.email,
        telefono: contacto.telefono ?? null,
      },
      canal: notificacion.canal,
      tipo: notificacion.tipo,
      asunto,
      cuerpo,
      referencia,
    });

    const instante = ahora();
    if (resultado.exito) {
      await repositorios.notificaciones.registrarIntento({
        notificacionId: notificacion.id,
        estado: 'enviado',
        errorCodigo: null,
        creadoEn: instante,
      });
      return repositorios.notificaciones.marcarEnviada({
        notificacionId: notificacion.id,
        enviadoEn: instante,
        actualizadoEn: instante,
      });
    }

    const errorCodigo = resultado.errorCodigo ?? 'ENVIO_FALLIDO';
    await repositorios.notificaciones.registrarIntento({
      notificacionId: notificacion.id,
      estado: 'fallido',
      errorCodigo,
      creadoEn: instante,
    });
    return repositorios.notificaciones.marcarFallida({
      notificacionId: notificacion.id,
      errorCodigo,
      actualizadoEn: instante,
    });
  }

  /**
   * Crea la notificación (clave de negocio por evento, destinatario y tipo) y envía. Si la
   * fila ya existía no se reenvía: la deduplicación de negocio hace seguro el redelivery
   * aunque la fila de `eventos_procesados` no estuviera (ADR 12/13).
   */
  async function notificar({ eventoId, usuarioId, tipo, referencia }) {
    const contacto = await servicioContactos.obtenerContacto(usuarioId);
    if (!contacto) {
      return null;
    }

    const instante = ahora();
    const guardada = await repositorios.notificaciones.guardarNotificacion(new Notificacion({
      id: randomUUID(),
      eventoId,
      destinatarioUsuarioId: usuarioId,
      tipo,
      canal: contacto.canalPreferido ?? 'email',
      estado: 'pendiente',
      reintentos: 0,
      creadoEn: instante,
      actualizadoEn: instante,
      enviadoEn: null,
    }));
    if (!guardada) {
      return null;
    }

    await intentarEnvio({ notificacion: guardada, contacto, referencia });
    return guardada;
  }

  /** Resuelve el contexto de un evento de viajes: participantes por el `viajeId`. */
  async function contextoViaje(evento) {
    const viajeId = evento.datos?.viajeId ?? evento.agregadoId;
    const participantes = await servicioViajesConsulta.obtenerParticipantes({ viajeId });
    if (!participantes) {
      return null;
    }
    return {
      participantes,
      referencia: { viajeId },
    };
  }

  /**
   * Resuelve el contexto de `despacho.solicitud_asignada`. Con el viaje ya creado se usan
   * sus participantes; si todavía no hay viaje (M9 reservas, corte temprano) se cae al
   * `clienteUsuarioId` que lleve el mensaje, y sin ninguno se omite la notificación.
   */
  async function contextoAsignacion(evento) {
    const viajeId = evento.datos?.viajeId ?? null;
    if (viajeId) {
      const participantes = await servicioViajesConsulta.obtenerParticipantes({ viajeId });
      if (participantes) {
        return { participantes, referencia: { viajeId } };
      }
    }
    const clienteUsuarioId = evento.datos?.clienteUsuarioId ?? null;
    if (clienteUsuarioId) {
      return {
        participantes: { clienteUsuarioId, conductorUsuarioId: null, clienteUsuarioIds: [clienteUsuarioId] },
        referencia: { solicitudId: evento.agregadoId },
      };
    }
    return null;
  }

  /** Resuelve el contexto de los eventos de pago: dueño y resumen de la orden. */
  async function contextoOrden(evento) {
    const ordenId = evento.datos?.ordenId ?? evento.agregadoId;
    let resumen = null;
    if (evento.datos?.usuarioId) {
      resumen = { ...evento.datos, ordenId: ordenId ?? evento.datos.ordenId };
    } else if (servicioTarifas?.obtenerResumenOrden) {
      resumen = await servicioTarifas.obtenerResumenOrden({ ordenId });
    }
    if (!resumen?.usuarioId) {
      return null;
    }
    return { resumen, referencia: { ordenId: resumen.ordenId } };
  }

  /** Notificación del actor por identificador, con la autorización de pertenencia resuelta. */
  async function notificacionPropiaDe({ actor, id }) {
    const notificacion = await repositorios.notificaciones.obtenerNotificacion(id);
    if (!notificacion) {
      throw new ErrorNotificacionNoEncontrada();
    }
    if (notificacion.destinatarioUsuarioId !== actor.id) {
      throw new ErrorNotificacionAjena();
    }
    return notificacion;
  }

  /** Genera y guarda un comprobante si no existe; devuelve `true` si se guardó uno nuevo. */
  async function comprobantePara({ tipo, referenciaId, usuarioId, datos }) {
    const existente = await repositorios.comprobantes.buscarPorReferencia({
      referenciaTipo: tipo, referenciaId, usuarioId,
    });
    if (existente) {
      return false;
    }

    const { pdf, hash } = await generadorComprobante.generar({ tipo, datos });
    const guardado = await repositorios.comprobantes.guardarComprobante({
      id: randomUUID(),
      referenciaTipo: tipo,
      referenciaId,
      usuarioId,
      pdfBytes: pdf,
      hashPdf: hash,
      creadoEn: ahora(),
    });
    return Boolean(guardado);
  }

  return {
    /**
     * Procesa un evento del outbox (ADR 12, decisión 2). Deduplica por `eventoId` antes de
     * cualquier efecto y vuelve a deduplicar por claves de negocio al escribir, de modo que
     * un redelivery de RabbitMQ no duplique notificaciones ni comprobantes. Los tipos
     * desconocidos se ignoran sin marcar el evento como procesado.
     */
    async procesarEvento(evento) {
      const { eventoId, tipo } = evento;
      if (await repositorios.eventosProcesados.estaProcesado(eventoId)) {
        return { duplicado: true };
      }

      const plan = PLANES_EVENTO[tipo];
      if (!plan) {
        return { ignorado: true };
      }

      let contexto;
      if (tipo.startsWith('viajes.')) {
        contexto = await contextoViaje(evento);
      } else if (tipo === 'despacho.solicitud_asignada') {
        contexto = await contextoAsignacion(evento);
      } else {
        contexto = await contextoOrden(evento);
      }

      let notificaciones = 0;
      let comprobantes = 0;

      if (contexto) {
        const destinatarioDe = {
          cliente: contexto.participantes?.clienteUsuarioId ?? null,
          conductor: contexto.participantes?.conductorUsuarioId ?? null,
          orden: contexto.resumen?.usuarioId ?? null,
        };

        for (const { tipo: tipoNotificacion, quien } of plan.destinatarios) {
          const usuarioId = destinatarioDe[quien];
          if (!usuarioId) {
            continue;
          }
          const guardada = await notificar({
            eventoId,
            usuarioId,
            tipo: tipoNotificacion,
            referencia: contexto.referencia,
          });
          if (guardada) {
            notificaciones += 1;
          }
        }

        if (plan.comprobante) {
          const comprobanteId = plan.comprobante === 'VIAJE'
            ? contexto.referencia.viajeId
            : contexto.resumen?.ordenId;
          const destinatarioId = plan.comprobante === 'VIAJE'
            ? destinatarioDe.cliente
            : destinatarioDe.orden;
          if (comprobanteId && destinatarioId) {
            try {
              const datos = plan.comprobante === 'VIAJE'
                ? await servicioViajesConsulta.aVistaDeViaje({
                  viajeId: comprobanteId,
                  solicitanteUsuarioId: destinatarioId,
                })
                : contexto.resumen;
              if (datos) {
                if (await comprobantePara({
                  tipo: plan.comprobante,
                  referenciaId: comprobanteId,
                  usuarioId: destinatarioId,
                  datos,
                })) {
                  comprobantes += 1;
                }
              }
            } catch (error) {
              // La vista del viaje es best-effort: una falla no impide notificar.
              logger.warn('no se pudo generar el comprobante del evento', {
                eventoId,
                tipo,
                error: error.message,
              });
            }
          }
        }
      }

      await repositorios.eventosProcesados.marcarProcesado({
        eventoId,
        tipo,
        procesadoEn: ahora(),
      });
      return { procesado: true, notificaciones, comprobantes };
    },

    /** Reenvío manual de una notificación fallida, por parte de su destinatario. */
    async reenviarNotificacion({ actor, notificacionId }) {
      const notificacion = await repositorios.notificaciones.obtenerNotificacion(notificacionId);
      if (!notificacion) {
        throw new ErrorNotificacionNoEncontrada();
      }
      if (notificacion.destinatarioUsuarioId !== actor.id) {
        throw new ErrorNotificacionAjena();
      }
      if (notificacion.estado !== 'fallida') {
        throw new ErrorNotificacionNoReenviable();
      }

      const contacto = await servicioContactos.obtenerContacto(actor.id);
      if (!contacto) {
        throw new ErrorDestinatarioSinContacto();
      }

      const actualizada = await intentarEnvio({
        notificacion,
        contacto,
        referencia: null,
      });
      return { notificacion: actualizada.aPublico() };
    },

    /**
     * RF-8.3 (ADR 13, decisión 2). Pide el token QR a M6, lo codifica y guarda la referencia
     * de la emisión. El token en claro sólo llega al proveedor del QR: no se persiste, no se
     * devuelve y no se registra.
     */
    async emitirQr({ actor, viajeId }) {
      const resultado = await servicioQrViajes.emitirTokenQr({
        viajeId,
        solicitanteUsuarioId: actor.id,
      });
      if (!resultado) {
        throw new ErrorQrNoDisponible();
      }

      const { dataUrl } = await proveedorQr.generarPng({ texto: resultado.token });

      const qr = new QrVerificacion({
        id: randomUUID(),
        viajeId: resultado.viajeId,
        tokenId: resultado.tokenId,
        expiraEn: resultado.expiraEn,
        creadoPor: actor.id,
        creadoEn: ahora(),
      });
      await repositorios.qrs.guardarQr(qr);

      return {
        id: qr.id,
        viajeId: qr.viajeId,
        tokenId: qr.tokenId,
        expiraEn: qr.expiraEn,
        qrDataUrl: dataUrl,
      };
    },

    /** Comprobante del viaje a pedido del pasajero. La pertenencia la verifica M6. */
    async generarComprobanteViaje({ actor, viajeId }) {
      let vista;
      try {
        vista = await servicioViajesConsulta.aVistaDeViaje({
          viajeId,
          solicitanteUsuarioId: actor.id,
        });
      } catch (error) {
        if (error?.esErrorDeDominio && error.codigo === 'VIAJE_AJENO') {
          throw new ErrorComprobanteAjeno();
        }
        throw error;
      }
      if (!vista) {
        throw new ErrorComprobanteNoDisponible();
      }

      const existente = await repositorios.comprobantes.buscarPorReferencia({
        referenciaTipo: 'VIAJE', referenciaId: viajeId, usuarioId: actor.id,
      });
      if (existente) {
        return {
          id: existente.id,
          referenciaTipo: existente.referenciaTipo,
          referenciaId: existente.referenciaId,
          creadoEn: existente.creadoEn,
        };
      }

      const { pdf, hash } = await generadorComprobante.generar({ tipo: 'VIAJE', datos: vista });
      const guardado = await repositorios.comprobantes.guardarComprobante({
        id: randomUUID(),
        referenciaTipo: 'VIAJE',
        referenciaId: viajeId,
        usuarioId: actor.id,
        pdfBytes: pdf,
        hashPdf: hash,
        creadoEn: ahora(),
      });
      if (!guardado) {
        const concurrente = await repositorios.comprobantes.buscarPorReferencia({
          referenciaTipo: 'VIAJE', referenciaId: viajeId, usuarioId: actor.id,
        });
        return {
          id: concurrente.id,
          referenciaTipo: concurrente.referenciaTipo,
          referenciaId: concurrente.referenciaId,
          creadoEn: concurrente.creadoEn,
        };
      }
      return {
        id: guardado.id,
        referenciaTipo: guardado.referenciaTipo,
        referenciaId: guardado.referenciaId,
        creadoEn: guardado.creadoEn,
      };
    },

    /** Entrega del PDF. Sólo el dueño; el resto recibe `COMPROBANTE_AJENO`. */
    async obtenerComprobante({ actor, comprobanteId }) {
      const comprobante = await repositorios.comprobantes.obtenerComprobante(comprobanteId);
      if (!comprobante) {
        throw new ErrorComprobanteNoDisponible();
      }
      if (comprobante.usuarioId !== actor.id) {
        throw new ErrorComprobanteAjeno();
      }
      const pdfBytes = await repositorios.comprobantes.obtenerPdf(comprobanteId);
      if (!pdfBytes) {
        throw new ErrorComprobanteNoDisponible();
      }
      return { comprobante: comprobante.aPublico(), pdfBytes };
    },

    async listarComprobantes({ actor, limite }) {
      const limiteNumerico = limiteDePagina(limite);
      const comprobantes = await repositorios.comprobantes.listarComprobantes({
        usuarioId: actor.id,
        limite: limiteNumerico,
      });
      return { comprobantes: comprobantes.map((comprobante) => comprobante.aPublico()) };
    },

    /** RF-8.6. Abre un ticket de soporte. Con referencia a un viaje, sólo sus participantes. */
    async abrirTicket({ actor, referenciaTipo, referenciaId = null, motivo, descripcion }) {
      if (!TIPOS_REFERENCIA_TICKET.includes(referenciaTipo)) {
        throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
          { campo: 'referenciaTipo', mensaje: `Debe ser ${TIPOS_REFERENCIA_TICKET.join(' o ')}.` },
        ]);
      }
      if (!MOTIVOS_TICKET.includes(motivo)) {
        throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
          { campo: 'motivo', mensaje: `Debe ser uno de: ${MOTIVOS_TICKET.join(', ')}.` },
        ]);
      }
      if (typeof descripcion !== 'string' ||
        !descripcion.trim() ||
        descripcion.trim().length > MAXIMO_DESCRIPCION_TICKET) {
        throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
          { campo: 'descripcion', mensaje: `Debe tener entre 1 y ${MAXIMO_DESCRIPCION_TICKET} caracteres.` },
        ]);
      }

      let referenciaResuelta = null;
      if (referenciaTipo === 'viaje') {
        if (!referenciaId) {
          throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
            { campo: 'referenciaId', mensaje: 'Un ticket de viaje exige el identificador del viaje.' },
          ]);
        }
        const participantes = await servicioViajesConsulta.obtenerParticipantes({
          viajeId: referenciaId,
        });
        if (!participanteDelViaje(participantes, actor.id)) {
          throw new ErrorTicketAjeno();
        }
        referenciaResuelta = referenciaId;
      }

      const instante = ahora();
      const ticket = new Ticket({
        id: randomUUID(),
        referenciaTipo,
        referenciaId: referenciaResuelta,
        motivo,
        descripcion: descripcion.trim(),
        estado: 'abierto',
        creadoPorUsuarioId: actor.id,
        asignadoAUsuarioId: null,
        creadoEn: instante,
        actualizadoEn: instante,
        cerradoEn: null,
      });
      await repositorios.tickets.guardarTicket(ticket);
      await repositorios.tickets.guardarHistorial({
        ticketId: ticket.id,
        estadoAnterior: null,
        estadoNuevo: 'abierto',
        actorUsuarioId: actor.id,
        creadoEn: instante,
      });

      return { ticket: ticket.aPublico() };
    },

    /**
     * Transición del ticket (ADR 13, decisión 5): la tabla única autoriza o rechaza, y el
     * repositorio la vuelve a verificar de forma condicional para que dos cambios simultáneos
     * no avancen el ticket dos veces.
     */
    async cambiarEstadoTicket({ actor, ticketId, transicion, asignadoAUsuarioId = null }) {
      const ticket = await repositorios.tickets.obtenerTicket(ticketId);
      if (!ticket) {
        throw new ErrorTicketNoEncontrado();
      }

      const autorizado = esPersonal(actor) ||
        (transicion === 'resolver' && ticket.asignadoAUsuarioId === actor.id);
      if (!autorizado) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Sólo un operador, un administrador o el responsable asignado pueden cambiar el ticket.',
        );
      }
      if (!transicionTicketPermitida(transicion, ticket.estado)) {
        throw new ErrorTransicionTicketNoPermitida();
      }

      const instante = ahora();
      const estadoNuevo = TRANSICIONES_TICKET[transicion].hacia;
      const asignado = transicion === 'atender'
        ? (asignadoAUsuarioId ?? actor.id)
        : ticket.asignadoAUsuarioId;
      const cerradoEn = transicion === 'cerrar' ? instante : null;

      const actualizado = await repositorios.tickets.actualizarEstado({
        ticketId,
        estadoEsperado: ticket.estado,
        estadoNuevo,
        asignadoAUsuarioId: transicion === 'atender' ? asignado : null,
        cerradoEn,
        actualizadoEn: instante,
      });
      if (!actualizado) {
        // Otro cambio ganó la carrera condicional entre la lectura y la escritura.
        throw new ErrorTransicionTicketNoPermitida();
      }

      await repositorios.tickets.guardarHistorial({
        ticketId,
        estadoAnterior: ticket.estado,
        estadoNuevo,
        actorUsuarioId: actor.id,
        creadoEn: instante,
      });

      return { ticket: actualizado.aPublico() };
    },

    /** Los propios o, para el personal de operación, todos. */
    async listarTickets({ actor, limite }) {
      const limiteNumerico = limiteDePagina(limite);
      const tickets = esPersonal(actor)
        ? await repositorios.tickets.listarTickets({ limite: limiteNumerico })
        : await repositorios.tickets.listarTickets({
          usuarioId: actor.id,
          limite: limiteNumerico,
        });
      return { tickets: tickets.map((ticket) => ticket.aPublico()) };
    },

    /**
     * Dueño, personal de operación o participante del viaje referenciado. Un ticket ajeno
     * responde `TICKET_AJENO` y uno inexistente `TICKET_NO_ENCONTRADO`.
     */
    async obtenerTicket({ actor, ticketId }) {
      const ticket = await repositorios.tickets.obtenerTicket(ticketId);
      if (!ticket) {
        throw new ErrorTicketNoEncontrado();
      }

      const esDueno = ticket.creadoPorUsuarioId === actor.id;
      let esParticipante = false;
      if (!esPersonal(actor) && !esDueno && ticket.referenciaTipo === 'viaje' && ticket.referenciaId) {
        const participantes = await servicioViajesConsulta.obtenerParticipantes({
          viajeId: ticket.referenciaId,
        });
        esParticipante = participanteDelViaje(participantes, actor.id);
      }

      if (!esPersonal(actor) && !esDueno && !esParticipante) {
        throw new ErrorTicketAjeno();
      }
      return { ticket: ticket.aPublico() };
    },

    async listarNotificaciones({ actor, limite, antesDe = null }) {
      const limiteNumerico = limiteDePagina(limite);
      const notificaciones = await repositorios.notificaciones.listarNotificaciones({
        destinatarioUsuarioId: actor.id,
        limite: limiteNumerico,
        antesDe,
      });
      return { notificaciones: notificaciones.map((notificacion) => notificacion.aPublico()) };
    },

    async obtenerNotificacion({ actor, id }) {
      const notificacion = await notificacionPropiaDe({ actor, id });
      return { notificacion: notificacion.aPublico() };
    },

    /** Seguimiento de entregas (RF-8.6): la autorización es la de la notificación dueña. */
    async listarIntentos({ actor, notificacionId }) {
      await notificacionPropiaDe({ actor, id: notificacionId });
      const intentos = await repositorios.notificaciones.listarIntentos({ notificacionId });
      return { intentos: intentos.map((intento) => intento.aPublico()) };
    },

    /**
     * Trabajo periódico de reintentos. Cada fila se intenta de forma independiente: un error
     * por fila no interrumpe la pasada (el trabajo no debe lanzar hacia afuera).
     */
    async reintentarPendientes({ limite = lote } = {}) {
      const pendientes = await repositorios.notificaciones.listarParaReintentar({
        ahora: ahora(),
        baseMs: reintentoBaseMs,
        maximo: reintentosMaximos,
        limite,
      });

      for (const notificacion of pendientes) {
        try {
          const contacto = await servicioContactos.obtenerContacto(
            notificacion.destinatarioUsuarioId,
          );
          if (!contacto) {
            // Sin contacto el reintento nunca puede progresar: se cuenta como intento fallido
            // para que el backoff acotado agote los reintentos y no repita para siempre.
            const instante = ahora();
            await repositorios.notificaciones.registrarIntento({
              notificacionId: notificacion.id,
              estado: 'fallido',
              errorCodigo: 'DESTINATARIO_SIN_CONTACTO',
              creadoEn: instante,
            });
            await repositorios.notificaciones.marcarFallida({
              notificacionId: notificacion.id,
              errorCodigo: 'DESTINATARIO_SIN_CONTACTO',
              actualizadoEn: instante,
            });
            continue;
          }
          await intentarEnvio({ notificacion, contacto, referencia: null });
        } catch (error) {
          logger.warn('reintento de notificación falló', {
            notificacionId: notificacion.id,
            error: error.message,
          });
        }
      }

      return { reintentados: pendientes.length };
    },
  };
}
