import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion, ErrorDeConflicto, ErrorDeValidacion, ErrorNoEncontrado,
} from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import { desplazamientoDeCursor, limiteDePagina } from '../paginacion.js';
import {
  ESTADOS_SOLICITUD_ACTIVOS, EventoDespacho, Oferta, SolicitudDespacho,
} from './modelos.js';
import {
  bandera, decisionOferta, motivo as validarMotivo, plazasSolicitadas, punto,
  recorridoValido, tipoVehiculoOpcional,
} from './valores.js';

const LIMITE_HISTORIAL = 20;

/**
 * Filtros del panel de operación de solicitudes (`GET /operador/solicitudes`). `activas`
 * agrupa los estados no terminales; `todas` no filtra por estado (se representa con `null`).
 * `completada` no es un valor de filtro: sólo aparece dentro de `todas`.
 */
const ESTADOS_DE_OPERACION = Object.freeze({
  buscando: Object.freeze(['buscando']),
  asignada: Object.freeze(['asignada']),
  sin_conductores: Object.freeze(['sin_conductores']),
  cancelada: Object.freeze(['cancelada']),
  activas: ESTADOS_SOLICITUD_ACTIVOS,
  todas: null,
});

function estadosDeOperacion(valor) {
  if (typeof valor !== 'string' || !Object.hasOwn(ESTADOS_DE_OPERACION, valor)) {
    throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
      {
        campo: 'estado',
        mensaje: 'Debe ser buscando, asignada, sin_conductores, cancelada, activas o todas.',
      },
    ]);
  }
  return ESTADOS_DE_OPERACION[valor];
}

function conflicto(codigo, mensaje) {
  throw new ErrorDeConflicto(codigo, mensaje);
}

export function crearCasosDespacho({
  repositorio,
  servicioConductores,
  servicioUbicacion,
  servicioMapas,
  reloj,
  configuracion,
}) {
  const ahora = () => reloj.ahora();

  function exigirCliente(actor) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CLIENTE', 'Se requiere el rol de pasajero.');
    }
  }

  function exigirConductor(actor) {
    if (actor.rol !== ROLES.CHOFER) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CONDUCTOR', 'Se requiere el rol de conductor.');
    }
  }

  function exigirPersonal(actor) {
    if (![ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol)) {
      throw new ErrorDeAutorizacion('ROL_INSUFICIENTE', 'Se requiere un operador o un administrador.');
    }
  }

  function puedeVer(actor, solicitud) {
    const participa = solicitud.clienteUsuarioId === actor.id ||
      solicitud.conductorUsuarioId === actor.id;
    if (!participa && ![ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol)) {
      throw new ErrorDeAutorizacion('SOLICITUD_AJENA', 'No tiene acceso a esta solicitud.');
    }
  }

  async function solicitudRequerida(solicitudId) {
    const solicitud = await repositorio.buscarSolicitud(solicitudId);
    if (!solicitud) {
      throw new ErrorNoEncontrado('SOLICITUD_NO_ENCONTRADA', 'La solicitud de viaje no existe.');
    }
    return solicitud;
  }

  function registrarEvento({ solicitudId, tipo, actorUsuarioId = null, datos = {} }) {
    return repositorio.registrarEvento(new EventoDespacho({
      id: randomUUID(),
      solicitudId,
      tipo,
      actorUsuarioId,
      datos,
      creadoEn: ahora(),
    }));
  }

  async function estimarRecorrido(origen, destino) {
    const ruta = await servicioMapas.estimarRuta({
      origen: { latitud: origen.latitud, longitud: origen.longitud },
      destino: { latitud: destino.latitud, longitud: destino.longitud },
    });
    return {
      distanciaMetros: ruta.distanciaMetros,
      duracionSegundos: ruta.duracionSegundos,
    };
  }

  /**
   * Emite una ronda de ofertas (RF-5.3 y RF-5.4). Nunca lanza por falta de candidatos:
   * la ausencia de candidatos se resuelve al vencer la ventana de búsqueda (RF-5.8).
   */
  async function emitirOfertas(solicitud, instante) {
    // Se consulta primero a quién ya se le ofreció esta solicitud, para podérselo pasar a M4:
    // así no gasta consultas evaluando conductores que esta ronda iba a descartar igual.
    const yaOfertados = new Set(await repositorio.listarConductoresOfertados(solicitud.id));

    // Se pide exactamente la cantidad que se va a ofertar. Antes se pedía la lista completa de
    // conductores del radio y se descartaba casi toda, de modo que el costo de emitir tres
    // ofertas crecía con la cantidad total de conductores conectados.
    const { candidatos } = await servicioUbicacion.buscarCercanos({
      origen: { latitud: solicitud.origen.latitud, longitud: solicitud.origen.longitud },
      radio: configuracion.radioBusquedaM,
      tipoVehiculo: solicitud.tipoVehiculo ?? undefined,
      plazas: solicitud.plazas,
      accesible: solicitud.accesible,
      limite: configuracion.ofertasSimultaneas,
      excluidos: yaOfertados,
    });

    // El filtro se conserva aunque M4 ya reciba `excluidos`: es barato, y la garantía de que a
    // nadie se le ofrece dos veces la misma solicitud no debe depender del otro módulo.
    const elegidos = candidatos
      .filter((candidato) => !yaOfertados.has(candidato.conductorUsuarioId))
      .slice(0, configuracion.ofertasSimultaneas);

    if (elegidos.length === 0) {
      return [];
    }

    const ofertas = elegidos.map((candidato) => new Oferta({
      id: randomUUID(),
      solicitudId: solicitud.id,
      conductorUsuarioId: candidato.conductorUsuarioId,
      vehiculoId: candidato.vehiculoId,
      estado: 'ofrecida',
      distanciaMetros: candidato.distanciaMetros,
      etaSegundos: candidato.etaSegundos,
      venceEn: new Date(instante.getTime() + configuracion.ofertaTtlMs),
      creadoEn: instante,
      respondidaEn: null,
    }));

    const guardadas = await repositorio.guardarOfertas(ofertas);

    for (const oferta of guardadas) {
      await registrarEvento({
        solicitudId: solicitud.id,
        tipo: 'oferta_emitida',
        datos: {
          ofertaId: oferta.id,
          conductorUsuarioId: oferta.conductorUsuarioId,
          venceEn: oferta.venceEn,
          distanciaMetros: oferta.distanciaMetros,
        },
      });
    }

    return guardadas;
  }

  async function nuevaSolicitud({ clienteUsuarioId, datos, reservaId = null, actorUsuarioId }) {
    const origen = punto(datos.origen, 'origen');
    const destino = punto(datos.destino, 'destino');
    const tipoVehiculo = tipoVehiculoOpcional(datos.tipoVehiculo);
    const plazas = plazasSolicitadas(datos.plazas, tipoVehiculo);
    const accesible = bandera(datos.accesible, 'accesible');
    const estimacion = await estimarRecorrido(origen, destino);
    recorridoValido({ origen, destino, distanciaMetros: estimacion.distanciaMetros });

    const instante = ahora();
    const solicitud = new SolicitudDespacho({
      id: randomUUID(),
      clienteUsuarioId,
      reservaId,
      origen,
      destino,
      tipoVehiculo,
      plazas,
      accesible,
      estado: 'buscando',
      conductorUsuarioId: null,
      vehiculoId: null,
      estimacion,
      buscaHasta: new Date(instante.getTime() + configuracion.busquedaMs),
      asignadaEn: null,
      cerradaEn: null,
      motivoCierre: null,
      creadoEn: instante,
      actualizadoEn: instante,
    });

    const creada = await repositorio.crearSolicitud(solicitud);
    if (!creada) {
      conflicto('SOLICITUD_ACTIVA', 'El cliente ya tiene una solicitud de viaje activa.');
    }

    await registrarEvento({
      solicitudId: creada.id,
      tipo: 'solicitud_creada',
      actorUsuarioId,
      datos: { origen: reservaId ? 'reserva' : 'inmediata', reservaId },
    });
    await registrarEvento({
      solicitudId: creada.id,
      tipo: 'busqueda_iniciada',
      datos: { buscaHasta: creada.buscaHasta, radioMetros: configuracion.radioBusquedaM },
    });

    const ofertas = await emitirOfertas(creada, instante);
    return { solicitud: creada, ofertasEmitidas: ofertas.length };
  }

  return {
    /** RF-5.1: estimación previa de distancia y duración del recorrido. */
    async estimar({ datos }) {
      const origen = punto(datos.origen, 'origen');
      const destino = punto(datos.destino, 'destino');
      const estimacion = await estimarRecorrido(origen, destino);
      recorridoValido({ origen, destino, distanciaMetros: estimacion.distanciaMetros });
      return { origen, destino, estimacion };
    },

    /** RF-5.1: solicitud de viaje inmediato. */
    async crearSolicitud({ actor, datos }) {
      exigirCliente(actor);
      const { solicitud, ofertasEmitidas } = await nuevaSolicitud({
        clienteUsuarioId: actor.id,
        datos,
        actorUsuarioId: actor.id,
      });
      return { solicitud: solicitud.aPublico(), ofertasEmitidas };
    },

    /**
     * RF-5.2: activación de una reserva vigente. Es idempotente respecto del identificador
     * de reserva: un reintento devuelve la solicitud ya creada en lugar de crear otra.
     */
    async crearSolicitudDesdeReserva({ actor, datos }) {
      exigirPersonal(actor);
      const existente = await repositorio.buscarSolicitudPorReserva(datos.reservaId);
      if (existente) {
        return { solicitud: existente.aPublico(), ofertasEmitidas: 0, reutilizada: true };
      }
      const { solicitud, ofertasEmitidas } = await nuevaSolicitud({
        clienteUsuarioId: datos.clienteUsuarioId,
        datos,
        reservaId: datos.reservaId,
        actorUsuarioId: actor.id,
      });
      return { solicitud: solicitud.aPublico(), ofertasEmitidas, reutilizada: false };
    },

    /** RF-5.3: nueva ronda de candidatos para una solicitud que sigue buscando. */
    async reintentarBusqueda({ actor, solicitudId }) {
      exigirPersonal(actor);
      const solicitud = await solicitudRequerida(solicitudId);
      if (solicitud.estado !== 'buscando') {
        conflicto('SOLICITUD_NO_BUSCA', 'La solicitud ya no está buscando conductores.');
      }
      const ofertas = await emitirOfertas(solicitud, ahora());
      return { solicitud: solicitud.aPublico(), ofertasEmitidas: ofertas.length };
    },

    async obtenerSolicitud({ actor, solicitudId }) {
      const solicitud = await solicitudRequerida(solicitudId);
      puedeVer(actor, solicitud);
      return { solicitud: solicitud.aPublico() };
    },

    async listarSolicitudesDeCliente({ actor, usuarioId = actor.id }) {
      if (actor.id !== usuarioId && ![ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol)) {
        throw new ErrorDeAutorizacion('SOLICITUD_AJENA', 'No tiene acceso a estas solicitudes.');
      }
      const solicitudes = await repositorio.listarSolicitudesDeCliente({
        clienteUsuarioId: usuarioId,
        limite: LIMITE_HISTORIAL,
      });
      return { solicitudes: solicitudes.map((solicitud) => solicitud.aPublico()) };
    },

    /**
     * Panel de operación de solicitudes (GET /operador/solicitudes). Sólo operadores y
     * administradores, y la regla vive acá además del router: el rol nunca se delega al
     * frontend. M5 pagina, cuenta y ordena dentro de su propio esquema; no consulta
     * `conductores` ni ningún otro.
     *
     * El orden es `creadoEn ASC` con `id ASC` como desempate estable, para atender primero
     * las búsquedas más antiguas sin que un desplazamiento repita ni salte filas. Los ítems
     * son la vista pública de la solicitud (`SolicitudDespacho.aPublico()`) más los conteos
     * `ofertasEmitidas` y `ofertasVigentes`; la lista completa de ofertas no se expone.
     * `ofertasVigentes` se calcula con el reloj del dominio, no con el estado que dejó la
     * tarea de vencimientos: una oferta `ofrecida` ya vencida no cuenta.
     */
    async listarSolicitudesOperacion({
      actor, estado = 'buscando', clienteUsuarioId, limite, cursor,
    }) {
      exigirPersonal(actor);
      const estados = estadosDeOperacion(estado);
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);

      const { solicitudes, total } = await repositorio.listarOperacion({
        estados,
        clienteUsuarioId: clienteUsuarioId ?? null,
        limite: limiteNumerico,
        desplazamiento,
        ahora: ahora(),
      });

      return {
        solicitudes: solicitudes.map(({ solicitud, ofertasEmitidas, ofertasVigentes }) => ({
          ...solicitud.aPublico(),
          ofertasEmitidas,
          ofertasVigentes,
        })),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /** RF-5.9: bitácora de búsqueda, oferta, rechazo, vencimiento, aceptación y cancelación. */
    async listarEventos({ actor, solicitudId }) {
      const solicitud = await solicitudRequerida(solicitudId);
      puedeVer(actor, solicitud);
      const eventos = await repositorio.listarEventos(solicitudId);
      return { eventos: eventos.map((evento) => evento.aPublico()) };
    },

    /** RF-5.5: el conductor ve sus ofertas vigentes. */
    async listarOfertasDeConductor({ actor }) {
      exigirConductor(actor);
      const ofertas = await repositorio.listarOfertasVigentesDeConductor({
        conductorUsuarioId: actor.id,
        ahora: ahora(),
      });
      return { ofertas: ofertas.map((oferta) => oferta.aPublico()) };
    },

    /**
     * RF-5.5 y RF-5.6. La aceptación sigue el orden de adquisición del ADR 4:
     * reservar al conductor en M3, reclamar la solicitud en M5 y compensar si el reclamo
     * falla. Exactamente un conductor queda asignado ante respuestas concurrentes.
     */
    async responderOferta({ actor, ofertaId, datos }) {
      exigirConductor(actor);
      const decision = decisionOferta(datos.decision);
      const oferta = await repositorio.buscarOferta(ofertaId);

      if (!oferta) {
        throw new ErrorNoEncontrado('OFERTA_NO_ENCONTRADA', 'La oferta no existe.');
      }
      if (oferta.conductorUsuarioId !== actor.id) {
        throw new ErrorDeAutorizacion('OFERTA_AJENA', 'La oferta pertenece a otro conductor.');
      }

      const instante = ahora();
      if (oferta.estado !== 'ofrecida') {
        conflicto('OFERTA_NO_VIGENTE', 'La oferta ya fue respondida o quedó sin efecto.');
      }
      if (oferta.venceEn <= instante) {
        await repositorio.responderOferta({ ofertaId, estado: 'vencida', ahora: instante });
        await registrarEvento({
          solicitudId: oferta.solicitudId,
          tipo: 'oferta_vencida',
          actorUsuarioId: actor.id,
          datos: { ofertaId },
        });
        conflicto('OFERTA_VENCIDA', 'La oferta venció antes de la respuesta.');
      }

      const solicitud = await solicitudRequerida(oferta.solicitudId);

      if (decision === 'rechazada') {
        const rechazada = await repositorio.responderOferta({
          ofertaId, estado: 'rechazada', ahora: instante,
        });
        if (!rechazada) {
          conflicto('OFERTA_NO_VIGENTE', 'La oferta ya fue respondida o quedó sin efecto.');
        }
        await registrarEvento({
          solicitudId: solicitud.id,
          tipo: 'oferta_rechazada',
          actorUsuarioId: actor.id,
          datos: { ofertaId },
        });
        if (solicitud.estado === 'buscando') {
          await emitirOfertas(solicitud, instante);
        }
        return { oferta: rechazada.aPublico(), solicitud: null };
      }

      // Corte temprano: si la solicitud ya se cerró, se responde sin tocar a M3. No elimina
      // la carrera, pero evita reservar y compensar a los conductores que llegan tarde.
      if (solicitud.estado !== 'buscando') {
        conflicto(
          'SOLICITUD_NO_DISPONIBLE',
          'La solicitud ya fue asignada a otro conductor o fue cancelada.',
        );
      }

      // Paso 1 del ADR 4: reservar al conductor en M3. Cubre Q-3, porque un conductor
      // con un viaje activo no está en estado `disponible`.
      const reservado = await servicioConductores.reservar({
        usuarioId: actor.id,
        tipo: solicitud.tipoVehiculo ?? undefined,
        plazas: solicitud.plazas,
        accesible: solicitud.accesible,
      });
      if (!reservado) {
        conflicto(
          'CONDUCTOR_NO_DISPONIBLE',
          'El conductor no está disponible para tomar esta solicitud.',
        );
      }

      // Paso 2: reclamo atómico de la solicitud.
      let asignada;
      try {
        asignada = await repositorio.asignar({
          solicitudId: solicitud.id,
          ofertaId,
          conductorUsuarioId: actor.id,
          vehiculoId: oferta.vehiculoId,
          ahora: instante,
        });
      } catch (error) {
        await servicioConductores.liberarReserva({ usuarioId: actor.id });
        throw error;
      }

      // Paso 3: compensar o confirmar. La compensación usa `liberarReserva`, no `liberar`:
      // perder la carrera devuelve al conductor a `disponible` en lugar de sacarlo de turno.
      if (!asignada) {
        await servicioConductores.liberarReserva({ usuarioId: actor.id });
        conflicto(
          'SOLICITUD_NO_DISPONIBLE',
          'La solicitud ya fue asignada a otro conductor o fue cancelada.',
        );
      }

      await servicioConductores.ocupar({ usuarioId: actor.id });

      await registrarEvento({
        solicitudId: solicitud.id,
        tipo: 'oferta_aceptada',
        actorUsuarioId: actor.id,
        datos: { ofertaId },
      });
      await registrarEvento({
        solicitudId: solicitud.id,
        tipo: 'solicitud_asignada',
        actorUsuarioId: actor.id,
        datos: { conductorUsuarioId: actor.id, vehiculoId: oferta.vehiculoId },
      });

      return { oferta: { ...oferta.aPublico(), estado: 'aceptada' }, solicitud: asignada.aPublico() };
    },

    /** RF-5.7: cancelación del cliente antes de que el viaje comience, o del operador. */
    async cancelarSolicitud({ actor, solicitudId, datos }) {
      const solicitud = await solicitudRequerida(solicitudId);
      const esCliente = solicitud.clienteUsuarioId === actor.id && actor.rol === ROLES.PASAJERO;
      const esPersonal = [ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol);
      if (!esCliente && !esPersonal) {
        throw new ErrorDeAutorizacion('SOLICITUD_AJENA', 'No puede cancelar esta solicitud.');
      }

      const razon = validarMotivo(datos.motivo);
      const cancelada = await repositorio.cancelar({
        solicitudId,
        motivo: razon,
        actorUsuarioId: actor.id,
        ahora: ahora(),
      });
      if (!cancelada) {
        conflicto('SOLICITUD_NO_CANCELABLE', 'La solicitud ya no admite cancelación.');
      }

      if (cancelada.conductorUsuarioId) {
        await servicioConductores.liberar({ usuarioId: cancelada.conductorUsuarioId });
      }

      await registrarEvento({
        solicitudId,
        tipo: 'solicitud_cancelada',
        actorUsuarioId: actor.id,
        datos: { motivo: razon, conductorUsuarioId: cancelada.conductorUsuarioId },
      });

      return { solicitud: cancelada.aPublico() };
    },

    /**
     * RF-5.4 y RF-5.8. Se ejecuta de forma periódica, con independencia de que el conductor
     * tenga la aplicación abierta: vence ofertas, cierra las búsquedas agotadas y vuelve a
     * ofertar a las solicitudes que siguen sin candidatos vigentes.
     */
    async procesarVencimientos() {
      const instante = ahora();

      const vencidas = await repositorio.vencerOfertas({ hasta: instante });
      for (const oferta of vencidas) {
        await registrarEvento({
          solicitudId: oferta.solicitudId,
          tipo: 'oferta_vencida',
          datos: { ofertaId: oferta.id, conductorUsuarioId: oferta.conductorUsuarioId },
        });
      }

      const agotadas = await repositorio.cerrarBusquedasAgotadas({ hasta: instante });
      for (const solicitud of agotadas) {
        await registrarEvento({
          solicitudId: solicitud.id,
          tipo: 'busqueda_agotada',
          datos: { motivo: 'sin_conductores' },
        });
      }

      const pendientes = await repositorio.listarBuscandoSinOfertasVigentes({ ahora: instante });
      let reofertadas = 0;
      for (const solicitud of pendientes) {
        const ofertas = await emitirOfertas(solicitud, instante);
        if (ofertas.length > 0) {
          reofertadas += 1;
        }
      }

      return {
        ofertasVencidas: vencidas.length,
        busquedasCerradas: agotadas.length,
        solicitudesReofertadas: reofertadas,
      };
    },

    /**
     * Puerto interno para M6 (RF-6.7): devuelve la solicitud al despacho cuando el conductor
     * cancela antes de que el viaje comience. La solicitud vuelve a `buscando`, se limpia el
     * conductor asignado y se extiende la ventana de búsqueda. El conductor que canceló no
     * vuelve a recibir oferta, porque `emitirOfertas` ya descarta a los que tuvieron una.
     */
    async reabrirSolicitud({ solicitudId, motivo: razon }) {
      const instante = ahora();
      const reabierta = await repositorio.reabrir({
        solicitudId,
        buscaHasta: new Date(instante.getTime() + configuracion.busquedaMs),
        ahora: instante,
      });

      if (!reabierta) {
        return null;
      }

      await registrarEvento({
        solicitudId,
        tipo: 'solicitud_reabierta',
        datos: { motivo: razon, buscaHasta: reabierta.buscaHasta },
      });

      const ofertas = await emitirOfertas(reabierta, instante);
      return { solicitud: reabierta.aPublico(), ofertasEmitidas: ofertas.length };
    },

    /**
     * Puerto interno para M6 (RF-6.5): cierra la solicitud como `completada` cuando el viaje
     * termina. La transición es condicional a `asignada`; si la solicitud ya era terminal
     * (por ejemplo, una cancelación concurrente) devuelve `null` y M6 no falla.
     */
    async completarSolicitud({ solicitudId }) {
      const completada = await repositorio.completar({ solicitudId, ahora: ahora() });
      if (!completada) {
        return null;
      }

      await registrarEvento({
        solicitudId,
        tipo: 'solicitud_completada',
        datos: { motivo: completada.motivoCierre },
      });

      return completada.aPublico();
    },

    /**
     * Puerto interno para M6 (RF-6.6): cierra la solicitud como `cancelada` cuando el viaje
     * asignado se cancela por el cliente, la operación o el conductor ya iniciado. No libera
     * al conductor: M6 ya llamó a M3. Si la solicitud ya era terminal, devuelve `null`.
     */
    async cancelarSolicitudDesdeViaje({ solicitudId, motivo: razon, actorUsuarioId, origen }) {
      const cancelada = await repositorio.cancelar({
        solicitudId,
        motivo: razon,
        actorUsuarioId,
        ahora: ahora(),
      });
      if (!cancelada) {
        return null;
      }

      await registrarEvento({
        solicitudId,
        tipo: 'solicitud_cancelada',
        actorUsuarioId,
        datos: { motivo: razon, origen },
      });

      return cancelada.aPublico();
    },

    /** Puerto interno para M6: datos de la asignación con la que se crea el viaje. */
    async obtenerAsignacion({ solicitudId }) {
      const solicitud = await repositorio.buscarSolicitud(solicitudId);
      if (!solicitud || solicitud.estado !== 'asignada') {
        return null;
      }
      return {
        solicitudId: solicitud.id,
        clienteUsuarioId: solicitud.clienteUsuarioId,
        conductorUsuarioId: solicitud.conductorUsuarioId,
        vehiculoId: solicitud.vehiculoId,
        origen: solicitud.origen,
        destino: solicitud.destino,
        estimacion: solicitud.estimacion,
        asignadaEn: solicitud.asignadaEn,
      };
    },
  };
}
