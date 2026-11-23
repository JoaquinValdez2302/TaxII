import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion, ErrorDeConflicto, ErrorDeValidacion, ErrorNoEncontrado,
} from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import { desplazamientoDeCursor, limiteDePagina } from '../paginacion.js';
import {
  ESTADOS_VIAJE_ACTIVOS, PasajeroViaje, TRANSICIONES, TransicionViaje, Viaje,
} from './modelos.js';
import {
  codigoVerificacionValido, distanciaRecorrida, duracionRecorrida,
  evaluarCargoCancelacion, generarCodigoVerificacion, generarTokenQr, hashearCodigo,
  hashearTokenQr, motivo as validarMotivo, puntoCompartido, qrTokenValido,
  recorridoCompartidoValido, texto,
} from './valores.js';

const LIMITE_HISTORIAL = 20;

/** Vigencia del token QR cuando el armado no la configura (RF-8.3, `VIAJES_QR_TTL_MS`). */
const TTL_QR_POR_OMISION_MS = 300_000;

/**
 * Filtros del panel de operación (`GET /operador/viajes`). `activo` agrupa los tres estados
 * no terminales; `todos` no filtra por estado (se representa con `null`).
 */
const ESTADOS_DE_OPERACION = Object.freeze({
  activo: ESTADOS_VIAJE_ACTIVOS,
  finalizado: Object.freeze(['finalizado']),
  cancelado: Object.freeze(['cancelado']),
  todos: null,
});

function estadoDeOperacion(valor) {
  if (typeof valor !== 'string' || !Object.hasOwn(ESTADOS_DE_OPERACION, valor)) {
    throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los datos no son válidos.', [
      {
        campo: 'estado',
        mensaje: 'Debe ser activo, finalizado, cancelado o todos.',
      },
    ]);
  }
  return ESTADOS_DE_OPERACION[valor];
}

function conflicto(codigo, mensaje) {
  throw new ErrorDeConflicto(codigo, mensaje);
}

export function crearCasosViajes({
  repositorio,
  servicioDespacho,
  servicioConductores,
  servicioTarifas,
  servicioMapas,
  servicioUbicacion,
  busEventos,
  reloj,
  configuracion,
  logger = { warn: () => {} },
}) {
  const ahora = () => reloj.ahora();
  const ttlQrMs = configuracion?.ttlQrMs ?? TTL_QR_POR_OMISION_MS;

  /**
   * Posición del conductor para el snapshot del SSE. Sólo mientras el viaje esté activo: de
   * un viaje cerrado no se informa dónde está el conductor, porque ya no es asunto de ese
   * pasajero. Un fallo del puerto devuelve `null` y no voltea la suscripción: el estado del
   * viaje es lo que no puede faltar, la posición es un extra.
   */
  async function posicionDelConductor(viaje) {
    if (!servicioUbicacion || !ESTADOS_VIAJE_ACTIVOS.includes(viaje.estado)) {
      return null;
    }
    try {
      return await servicioUbicacion.obtenerPosicionDeConductor({
        conductorUsuarioId: viaje.conductorUsuarioId,
      });
    } catch (error) {
      logger.warn('no se pudo leer la posición del conductor para el snapshot', {
        viajeId: viaje.id, error: error.message,
      });
      return null;
    }
  }

  function esPersonal(actor) {
    return [ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol);
  }

  function exigirPersonal(actor) {
    if (!esPersonal(actor)) {
      throw new ErrorDeAutorizacion('ROL_INSUFICIENTE', 'Se requiere un operador o un administrador.');
    }
  }

  async function viajeRequerido(viajeId) {
    const viaje = await repositorio.buscar(viajeId);
    if (!viaje) {
      throw new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
    }
    return viaje;
  }

  /** El rol nunca alcanza por sí solo: se exige además pertenencia al viaje. */
  async function exigirAcceso(actor, viaje) {
    if (viaje.participa(actor.id) || esPersonal(actor)) {
      return;
    }
    if (actor.rol === ROLES.PASAJERO &&
      await repositorio.esPasajero({ viajeId: viaje.id, clienteUsuarioId: actor.id })) {
      return;
    }
    throw new ErrorDeAutorizacion('VIAJE_AJENO', 'No tiene acceso a este viaje.');
  }

  function exigirConductorDelViaje(actor, viaje) {
    if (actor.rol !== ROLES.CHOFER) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CONDUCTOR', 'Se requiere el rol de conductor.');
    }
    if (viaje.conductorUsuarioId !== actor.id) {
      throw new ErrorDeAutorizacion('VIAJE_AJENO', 'El viaje está asignado a otro conductor.');
    }
  }

  function exigirClienteDelViaje(actor, viaje) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CLIENTE', 'Se requiere el rol de pasajero.');
    }
    if (viaje.clienteUsuarioId !== actor.id) {
      throw new ErrorDeAutorizacion('VIAJE_AJENO', 'El viaje pertenece a otro cliente.');
    }
  }

  /**
   * Registra la transición en el historial no destructivo (RF-6.8) y la publica por el bus
   * para los suscriptores del SSE. La secuencia la asigna el repositorio.
   */
  async function registrar({
    viaje, tipo, estadoAnterior, estadoNuevo, actor, motivo = null, datos = {},
  }) {
    const transicion = await repositorio.registrarTransicion(new TransicionViaje({
      id: randomUUID(),
      viajeId: viaje.id,
      tipo,
      estadoAnterior,
      estadoNuevo,
      actorUsuarioId: actor?.id ?? null,
      actorRol: actor?.rol ?? null,
      motivo,
      datos,
      creadoEn: ahora(),
    }));
    busEventos.publicar(viaje.id, transicion.aEvento());
    return transicion;
  }

  /**
   * Aplica una transición de la tabla única de `modelos.js` (RF-6.1). Verifica el estado
   * contra la tabla antes de tocar la base, y la base vuelve a verificarlo de forma
   * condicional: dos peticiones simultáneas no pueden ambas avanzar el viaje.
   */
  async function transicionar({ viaje, nombre, actor, campos = {}, tipo, motivo = null, datos = {} }) {
    const transicion = TRANSICIONES[nombre];

    if (!transicion.desde.includes(viaje.estado)) {
      conflicto(
        'TRANSICION_NO_PERMITIDA',
        `Un viaje en estado ${viaje.estado} no admite esta operación.`,
      );
    }

    const instante = ahora();
    const actualizado = await repositorio.aplicarTransicion({
      viajeId: viaje.id,
      transicion: nombre,
      estadoNuevo: transicion.hacia,
      campos,
      ahora: instante,
    });

    if (!actualizado) {
      conflicto(
        'TRANSICION_NO_PERMITIDA',
        'El viaje cambió de estado mientras se procesaba la operación.',
      );
    }

    await registrar({
      viaje: actualizado,
      tipo,
      estadoAnterior: viaje.estado,
      estadoNuevo: transicion.hacia,
      actor,
      motivo,
      datos,
    });

    return actualizado;
  }

  async function cancelar({ actor, viajeId, datos, nombreTransicion, origenCancelacion }) {
    const viaje = await viajeRequerido(viajeId);
    const razon = validarMotivo(datos.motivo);

    const cargo = evaluarCargoCancelacion({
      viaje,
      origenCancelacion,
      ahora: ahora(),
      graciaMs: configuracion.graciaCancelacionMs,
    });

    /**
     * RF-6.6 y RF-7.4 (ADR 11, adenda de reintegros). M6 decide si corresponde cargo; M7
     * calcula el importe y lo registra como orden `cancelacion`. El registro es best-effort a
     * propósito: si M7 o su pasarela no están disponibles, la cancelación igual se completa y
     * el snapshot queda con `origen: 'no-disponible'` para conciliar. La conciliación es
     * reintentar `registrarCargoCancelacion` (idempotente por viaje, pagador y tipo) o pagar la
     * orden pendiente con `pagarOrden`.
     */
    let cargoCancelacion = { aplica: false, motivo: cargo.motivo, importe: 0, moneda: null, origen: null };
    if (cargo.aplica) {
      try {
        const registro = await servicioTarifas.registrarCargoCancelacion({
          viaje,
          motivo: cargo.motivo,
        });
        cargoCancelacion = {
          aplica: true,
          motivo: cargo.motivo,
          importe: registro.importe,
          moneda: registro.moneda,
          origen: registro.origen,
          ordenId: registro.ordenId,
          estado: registro.estado,
        };
      } catch (error) {
        logger?.warn?.('no se pudo registrar el cargo de cancelación', {
          viajeId: viaje.id,
          error: error.message,
        });
        cargoCancelacion = {
          aplica: true,
          motivo: cargo.motivo,
          importe: null,
          moneda: null,
          origen: 'no-disponible',
          ordenId: null,
          estado: null,
        };
      }
    }

    const estadoPrevio = viaje.estado;
    const cancelado = await transicionar({
      viaje,
      nombre: nombreTransicion,
      actor,
      campos: {
        canceladoEn: ahora(),
        canceladoPor: origenCancelacion,
        motivoCancelacion: razon,
        cargoCancelacion,
      },
      tipo: 'viaje_cancelado',
      motivo: razon,
      datos: { canceladoPor: origenCancelacion, cargoCancelacion },
    });

    // El conductor queda fuera de servicio hasta volver a anunciarse, igual que al finalizar.
    await servicioConductores.liberar({ usuarioId: cancelado.conductorUsuarioId });

    /**
     * Cierre de la solicitud cruzando a M5. Es secuencial e idempotente por estado
     * condicional, no una transacción distribuida: igual que `liberar`, si la solicitud ya
     * fue cerrada por otra operación el puerto devuelve `null` y el viaje no falla (Q-2).
     */
    let solicitudReabierta = false;
    if (origenCancelacion === 'conductor' && estadoPrevio !== 'en_curso') {
      // RF-6.7: antes de comenzar, la solicitud vuelve al despacho y busca otro conductor.
      const reabierta = await servicioDespacho.reabrirSolicitud({
        solicitudId: cancelado.solicitudId,
        motivo: `El conductor canceló el viaje: ${razon}`,
      });
      solicitudReabierta = Boolean(reabierta);
    } else {
      // Cliente, operación y conductor ya iniciado cierran la solicitud como cancelada.
      await servicioDespacho.cancelarSolicitudDesdeViaje({
        solicitudId: cancelado.solicitudId,
        motivo: razon,
        actorUsuarioId: actor.id,
        origen: origenCancelacion,
      });
    }

    return { viaje: cancelado.aPublico(), solicitudReabierta };
  }

  function exigirClienteCompartido(actor) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CLIENTE', 'Se requiere el rol de pasajero.');
    }
  }

  function redondear(valor) {
    return Math.round(valor * 100) / 100;
  }

  /**
   * Compatibilidad de la variante C (ADR 9, decisión 3): el desvío y la demora se miden
   * contra el recorrido principal del viaje. El cálculo es determinista y no usa la posición
   * del conductor, de modo que el pasajero puede cotizar antes de confirmar.
   */
  async function calcularCompatibilidad({ viaje, origen, destino }) {
    if (!servicioMapas) {
      conflicto('MAPAS_NO_DISPONIBLE', 'No hay servicio de mapas para evaluar la incorporación.');
    }

    const [base, haciaOrigen, tramo, haciaDestino] = await Promise.all([
      servicioMapas.estimarRuta({ origen: viaje.origen, destino: viaje.destino }),
      servicioMapas.estimarRuta({ origen: viaje.origen, destino: origen }),
      servicioMapas.estimarRuta({ origen, destino }),
      servicioMapas.estimarRuta({ origen: destino, destino: viaje.destino }),
    ]);

    const distanciaMetros = [haciaOrigen, tramo, haciaDestino]
      .reduce((total, ruta) => total + (Number(ruta?.distanciaMetros) || 0), 0);
    const duracionSegundos = [haciaOrigen, tramo, haciaDestino]
      .reduce((total, ruta) => total + (Number(ruta?.duracionSegundos) || 0), 0);
    const desvioMetros = Math.max(0, distanciaMetros - (Number(base?.distanciaMetros) || 0));
    const demoraSegundos = Math.max(0, duracionSegundos - (Number(base?.duracionSegundos) || 0));

    return {
      ruta: { distanciaMetros, duracionSegundos },
      desvioMetros: redondear(desvioMetros),
      demoraSegundos: redondear(demoraSegundos),
    };
  }

  async function validarIncorporacion({ actor, viaje, origen, destino }) {
    exigirClienteCompartido(actor);

    if (viaje.estado === 'en_curso') {
      conflicto(
        'INCORPORACION_NO_PERMITIDA',
        'El viaje ya está en curso; no admite nuevos pasajeros.',
      );
    }
    if (!['asignado', 'arribado'].includes(viaje.estado)) {
      conflicto(
        'INCORPORACION_NO_PERMITIDA',
        `Un viaje en estado ${viaje.estado} no admite nuevos pasajeros.`,
      );
    }
    if (viaje.esClientePrincipal(actor.id) ||
      await repositorio.esPasajeroActivo({ viajeId: viaje.id, clienteUsuarioId: actor.id })) {
      conflicto('YA_ES_PASAJERO', 'El cliente ya participa de este viaje.');
    }
    if (await repositorio.buscarActivoDeCliente(actor.id)) {
      conflicto('CLIENTE_CON_VIAJE_ACTIVO', 'El cliente ya tiene otro viaje activo.');
    }

    const acompanantes = await repositorio.listarPasajerosActivos({ viajeId: viaje.id });
    const ocupados = 1 + acompanantes.length;
    if (ocupados >= viaje.capacidadPasajeros) {
      conflicto(
        'VIAJE_SIN_CAPACIDAD',
        `El viaje no tiene lugares disponibles (${viaje.capacidadPasajeros} en total).`,
      );
    }

    recorridoCompartidoValido({ origen, destino });
    const compatibilidad = await calcularCompatibilidad({ viaje, origen, destino });

    if (compatibilidad.desvioMetros > configuracion.compartidoDesvioMaximoM ||
      compatibilidad.demoraSegundos > configuracion.compartidoDemoraMaximaS) {
      conflicto(
        'RUTA_INCOMPATIBLE',
        'El recorrido se desvía más de lo admitido para compartir el viaje.',
      );
    }

    return {
      acompanantes,
      compatibilidad,
      cantidadPasajeros: ocupados + 1,
    };
  }

  async function cotizarCompartido({ viaje, cantidadPasajeros, compatibilidad }) {
    const estimacion = await servicioTarifas.estimarViajeCompartido({
      viaje,
      ruta: compatibilidad.ruta,
      cantidadPasajeros,
    });

    return {
      importe: estimacion.importe,
      moneda: estimacion.moneda,
      origen: estimacion.origen,
      reglaReparto: estimacion.reglaReparto ?? 'partes_iguales',
      detalle: estimacion.detalle ?? {},
      desvioMetros: compatibilidad.desvioMetros,
      demoraSegundos: compatibilidad.demoraSegundos,
    };
  }

  function conflictoIncorporacion(motivo) {
    switch (motivo) {
      case 'sin_capacidad':
        conflicto('VIAJE_SIN_CAPACIDAD', 'Otro pasajero ocupó el último lugar.');
        break;
      case 'cliente_ocupado':
        conflicto('CLIENTE_CON_VIAJE_ACTIVO', 'El cliente ya tiene otro viaje activo.');
        break;
      case 'ya_es_pasajero':
        conflicto('YA_ES_PASAJERO', 'El cliente ya participa de este viaje.');
        break;
      case 'no_encontrado':
        throw new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
      default:
        conflicto(
          'INCORPORACION_NO_PERMITIDA',
          'El viaje cambió de estado mientras se procesaba la incorporación.',
        );
    }
  }

  function pasajeroPrincipal(viaje) {
    return {
      id: null,
      viajeId: viaje.id,
      clienteUsuarioId: viaje.clienteUsuarioId,
      principal: true,
      origen: viaje.origen,
      destino: viaje.destino,
      estado: 'activo',
      desvioMetros: 0,
      demoraSegundos: 0,
      precio: null,
      incorporadoEn: viaje.creadoEn,
      creadoEn: viaje.creadoEn,
      actualizadoEn: viaje.actualizadoEn,
    };
  }

  return {
    /**
     * RF-6.1. Crea el viaje a partir de una asignación de M5 (ADR 8, decisión 7).
     * Idempotente respecto de `solicitudId`, garantizado además por índice único.
     */
    async crearViaje({ actor, datos }) {
      const asignacion = await servicioDespacho.obtenerAsignacion({
        solicitudId: datos.solicitudId,
      });
      if (!asignacion) {
        throw new ErrorNoEncontrado(
          'ASIGNACION_NO_ENCONTRADA',
          'No existe una solicitud asignada con ese identificador.',
        );
      }

      const esConductorAsignado = actor.rol === ROLES.CHOFER &&
        asignacion.conductorUsuarioId === actor.id;
      if (!esConductorAsignado && !esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ASIGNACION_AJENA',
          'Sólo el conductor asignado o un operador pueden abrir el viaje.',
        );
      }

      const existente = await repositorio.buscarPorSolicitud(datos.solicitudId);
      if (existente) {
        return { viaje: existente.aPublico(), reutilizado: true };
      }

      // La capacidad se congela al abrir el viaje (ADR 9, decisión 2). Si el adaptador de M3
      // todavía no expone la consulta, se conserva una sola plaza: nunca se inventa capacidad.
      const capacidad = servicioConductores.obtenerCapacidadVehiculo
        ? await servicioConductores.obtenerCapacidadVehiculo({
          usuarioId: asignacion.conductorUsuarioId,
          vehiculoId: asignacion.vehiculoId,
        })
        : 1;

      const instante = ahora();
      const viaje = new Viaje({
        id: randomUUID(),
        solicitudId: asignacion.solicitudId,
        clienteUsuarioId: asignacion.clienteUsuarioId,
        conductorUsuarioId: asignacion.conductorUsuarioId,
        vehiculoId: asignacion.vehiculoId,
        origen: asignacion.origen,
        destino: asignacion.destino,
        estado: 'asignado',
        estimacion: asignacion.estimacion,
        recorrido: null,
        capacidadPasajeros: capacidad ?? 1,
        arribadoEn: null,
        iniciadoEn: null,
        finalizadoEn: null,
        canceladoEn: null,
        canceladoPor: null,
        motivoCancelacion: null,
        cargoCancelacion: null,
        codigoEmitido: false,
        intentosCodigo: 0,
        inicioBloqueado: false,
        creadoEn: instante,
        actualizadoEn: instante,
      });

      const creado = await repositorio.crear(viaje);
      if (!creado) {
        const concurrente = await repositorio.buscarPorSolicitud(datos.solicitudId);
        return { viaje: concurrente.aPublico(), reutilizado: true };
      }

      await registrar({
        viaje: creado,
        tipo: 'viaje_creado',
        estadoAnterior: null,
        estadoNuevo: 'asignado',
        actor,
        datos: { solicitudId: creado.solicitudId },
      });

      return { viaje: creado.aPublico(), reutilizado: false };
    },

    /** RF-6.2. Estado actual y resumen del viaje, para cualquier parte autorizada. */
    async obtenerViaje({ actor, viajeId }) {
      const viaje = await viajeRequerido(viajeId);
      await exigirAcceso(actor, viaje);
      return { viaje: viaje.aPublico() };
    },

    /** RF-6.2. Resumen del viaje activo del actor, para la pantalla principal. */
    async obtenerViajeActivo({ actor }) {
      let viaje = null;
      if (actor.rol === ROLES.PASAJERO) {
        viaje = await repositorio.buscarActivoDeCliente(actor.id);
      } else if (actor.rol === ROLES.CHOFER) {
        viaje = await repositorio.buscarActivoDeConductor(actor.id);
      } else {
        exigirPersonal(actor);
      }

      return { viaje: viaje ? viaje.aPublico() : null };
    },

    /** RF-6.8. Historial no destructivo de estados, actores, fechas y motivos. */
    async listarTransiciones({ actor, viajeId, desdeSecuencia }) {
      const viaje = await viajeRequerido(viajeId);
      await exigirAcceso(actor, viaje);
      const transiciones = await repositorio.listarTransiciones({ viajeId, desdeSecuencia });
      return { transiciones: transiciones.map((transicion) => transicion.aPublico()) };
    },

    /** RF-6.3. El conductor asignado declara que llegó al punto de retiro. */
    async declararArribo({ actor, viajeId }) {
      const viaje = await viajeRequerido(viajeId);
      exigirConductorDelViaje(actor, viaje);

      const arribado = await transicionar({
        viaje,
        nombre: 'arribar',
        actor,
        campos: { arribadoEn: ahora() },
        tipo: 'conductor_arribo',
      });

      return { viaje: arribado.aPublico() };
    },

    /**
     * RF-6.4. El viaje sólo inicia con el código de un solo uso que tiene el cliente.
     * El contador de intentos fallidos se incrementa de forma atómica y bloquea al sexto.
     *
     * RF-8.3 (ADR 13, decisión 2): en lugar del código, el conductor puede presentar un token
     * QR emitido por el cliente. El token es una prueba independiente del código: no exige
     * `codigoEmitido` ni toca el contador de intentos, pero sí respeta `inicioBloqueado`, que
     * sólo el cliente desbloquea emitiendo un código nuevo. El token se consume de forma
     * atómica y de un solo uso; si venció, ya se usó o no existe, responde `QR_NO_VALIDO`.
     */
    async iniciarViaje({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      exigirConductorDelViaje(actor, viaje);

      const conQr = Object.hasOwn(datos, 'qrToken');
      const codigo = conQr ? null : codigoVerificacionValido(datos.codigoVerificacion);
      const qrToken = conQr ? qrTokenValido(datos.qrToken) : null;

      if (!TRANSICIONES.iniciar.desde.includes(viaje.estado)) {
        conflicto(
          'TRANSICION_NO_PERMITIDA',
          `Un viaje en estado ${viaje.estado} no admite esta operación.`,
        );
      }

      if (!conQr) {
        if (!viaje.codigoEmitido) {
          conflicto(
            'CODIGO_NO_EMITIDO',
            'El cliente todavía no emitió el código de inicio del viaje.',
          );
        }
        if (viaje.inicioBloqueado) {
          conflicto(
            'INICIO_BLOQUEADO',
            'Se agotaron los intentos de verificación. El cliente debe emitir un código nuevo.',
          );
        }

        const verificacion = await repositorio.verificarCodigo({
          viajeId,
          codigo: hashearCodigo(codigo),
          intentosMaximos: configuracion.intentosCodigoMaximos,
          ahora: ahora(),
        });

        if (!verificacion.coincide) {
          await registrar({
            viaje,
            tipo: 'intento_fallido',
            estadoAnterior: viaje.estado,
            estadoNuevo: viaje.estado,
            actor,
            datos: { intentos: verificacion.intentos, bloqueado: verificacion.bloqueado },
          });
          if (verificacion.bloqueado) {
            conflicto(
              'INICIO_BLOQUEADO',
              'Se agotaron los intentos de verificación. El cliente debe emitir un código nuevo.',
            );
          }
          conflicto(
            'CODIGO_VERIFICACION_INVALIDO',
            `El código de verificación no es correcto. Intentos restantes: ${
              configuracion.intentosCodigoMaximos - verificacion.intentos
            }.`,
          );
        }
      } else {
        if (viaje.inicioBloqueado) {
          conflicto(
            'INICIO_BLOQUEADO',
            'Se agotaron los intentos de verificación. El cliente debe emitir un código nuevo.',
          );
        }

        const consumido = await repositorio.consumirTokenQr({
          viajeId,
          tokenHash: hashearTokenQr(qrToken),
          ahora: ahora(),
        });
        if (!consumido) {
          throw new ErrorDeValidacion(
            'QR_NO_VALIDO',
            'El token QR no es válido: venció, ya fue usado o no existe.',
          );
        }
      }

      const iniciado = await transicionar({
        viaje,
        nombre: 'iniciar',
        actor,
        campos: { iniciadoEn: ahora() },
        tipo: 'viaje_iniciado',
      });

      return { viaje: iniciado.aPublico() };
    },

    /**
     * RF-6.4. El cliente emite el código con el que el conductor podrá iniciar el viaje.
     * Sólo se guarda su hash, así que el código en claro se devuelve una única vez, acá.
     * Cada emisión invalida la anterior y reinicia el contador de intentos fallidos: es el
     * cliente, no el conductor, quien puede desbloquear un inicio bloqueado.
     */
    async emitirCodigoVerificacion({ actor, viajeId }) {
      const viaje = await viajeRequerido(viajeId);
      exigirClienteDelViaje(actor, viaje);

      if (!['asignado', 'arribado'].includes(viaje.estado)) {
        conflicto(
          'TRANSICION_NO_PERMITIDA',
          `Un viaje en estado ${viaje.estado} no admite emitir un código de inicio.`,
        );
      }

      const codigo = generarCodigoVerificacion();
      const actualizado = await repositorio.emitirCodigo({
        viajeId,
        codigoHash: hashearCodigo(codigo),
        ahora: ahora(),
      });

      await registrar({
        viaje: actualizado,
        tipo: 'codigo_emitido',
        estadoAnterior: viaje.estado,
        estadoNuevo: viaje.estado,
        actor,
      });

      return { viaje: actualizado.aPublico(), codigoVerificacion: codigo };
    },

    /**
     * RF-8.3, ADR 13 (decisión 2). El cliente emite un token QR opaco de un solo uso con el
     * que el conductor podrá iniciar el viaje sin escribir el código. No es el código de
     * 6 dígitos: tiene entropía alta, expira (`VIAJES_QR_TTL_MS`) y sólo se guarda su hash,
     * así que el token en claro se devuelve una única vez, acá. Cada emisión invalida el
     * token anterior. Emitir un QR no es una transición del viaje: no registra historial ni
     * toca `codigoEmitido`, los intentos o el bloqueo del código.
     */
    async emitirTokenQr({ actor, viajeId }) {
      const viaje = await viajeRequerido(viajeId);
      exigirClienteDelViaje(actor, viaje);

      if (!['asignado', 'arribado'].includes(viaje.estado)) {
        conflicto(
          'TRANSICION_NO_PERMITIDA',
          `Un viaje en estado ${viaje.estado} no admite emitir un token QR de inicio.`,
        );
      }

      const token = generarTokenQr();
      const instante = ahora();
      const expiraEn = new Date(instante.getTime() + ttlQrMs);
      const resultado = await repositorio.guardarTokenQr({
        viajeId,
        tokenHash: hashearTokenQr(token),
        emitidoEn: instante,
        expiraEn,
        creadoPor: actor.id,
      });

      if (!resultado) {
        throw new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
      }

      return {
        viajeId,
        tokenId: resultado.id,
        token,
        expiraEn,
      };
    },

    /** RF-6.5. El conductor finaliza registrando distancia, duración y observaciones. */
    async finalizarViaje({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      exigirConductorDelViaje(actor, viaje);

      // El estado se verifica antes de armar el recorrido: si el viaje no está en curso,
      // `iniciadoEn` es nulo y el cálculo de la duración produciría un error de validación
      // que taparía la verdadera causa del rechazo.
      if (!TRANSICIONES.finalizar.desde.includes(viaje.estado)) {
        conflicto(
          'TRANSICION_NO_PERMITIDA',
          `Un viaje en estado ${viaje.estado} no admite esta operación.`,
        );
      }

      const instante = ahora();
      const recorrido = {
        distanciaMetros: distanciaRecorrida(datos.distanciaMetros),
        duracionSegundos: duracionRecorrida(
          datos.duracionSegundos ??
            Math.max(0, Math.round((instante.getTime() - new Date(viaje.iniciadoEn).getTime()) / 1000)),
        ),
        observaciones: texto(datos.observaciones, 'observaciones', 500),
      };

      const finalizado = await transicionar({
        viaje,
        nombre: 'finalizar',
        actor,
        campos: { finalizadoEn: instante, recorrido },
        tipo: 'viaje_finalizado',
        datos: { recorrido },
      });

      await servicioConductores.liberar({ usuarioId: finalizado.conductorUsuarioId });

      // La solicitud se completa después de la transición del viaje. Igual que `liberar`, el
      // cierre cruza a M5 de forma secuencial y su idempotencia es el estado condicional: si
      // la solicitud ya era terminal, el puerto devuelve `null` y la finalización no falla.
      await servicioDespacho.completarSolicitud({ solicitudId: finalizado.solicitudId });

      /**
       * RF-7.3, RF-7.6 y ADR 11 (adenda de pagos): M7 registra la tarifa final y, si el
       * pagador tiene método predeterminado, autoriza y captura. Es best-effort a
       * propósito: el viaje ya quedó finalizado y una caída de M7 o de la pasarela no puede
       * revertirlo. La conciliación es volver a llamar a `registrarTarifaFinal` (idempotente
       * por viaje/pagador) o pagar la orden pendiente con `pagarOrden`.
       */
      if (typeof servicioTarifas?.registrarTarifaFinal === 'function') {
        try {
          const acompanantes = await repositorio.listarPasajeros({ viajeId: finalizado.id });
          const pagadores = [...new Set([
            finalizado.clienteUsuarioId,
            ...acompanantes.map((pasajero) => pasajero.clienteUsuarioId),
          ])];
          await servicioTarifas.registrarTarifaFinal({
            viaje: finalizado,
            pasajeros: pagadores,
          });
        } catch (error) {
          logger?.warn?.('no se pudo registrar la tarifa final del viaje', {
            viajeId: finalizado.id,
            error: error.message,
          });
        }
      }

      return { viaje: finalizado.aPublico() };
    },

    /** RF-6.6. Cancelación del cliente, con evaluación de cargo. */
    async cancelarPorCliente({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      exigirClienteDelViaje(actor, viaje);
      return cancelar({
        actor, viajeId, datos,
        nombreTransicion: 'cancelarCliente',
        origenCancelacion: 'cliente',
      });
    },

    /** RF-6.7. Cancelación del conductor, que devuelve la solicitud al despacho. */
    async cancelarPorConductor({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      exigirConductorDelViaje(actor, viaje);
      return cancelar({
        actor, viajeId, datos,
        nombreTransicion: 'cancelarConductor',
        origenCancelacion: 'conductor',
      });
    },

    /** RF-6.6. Cancelación de operación, única admitida con el viaje en curso. */
    async cancelarPorOperador({ actor, viajeId, datos }) {
      exigirPersonal(actor);
      return cancelar({
        actor, viajeId, datos,
        nombreTransicion: 'cancelarOperador',
        origenCancelacion: 'operador',
      });
    },

    /**
     * Suscripción al flujo de eventos del viaje (ADR 8, decisión 5). Devuelve el estado
     * actual, los eventos posteriores a `desdeSecuencia` y una función para cancelar.
     */
    async suscribirse({ actor, viajeId, desdeSecuencia, escucha }) {
      const viaje = await viajeRequerido(viajeId);
      await exigirAcceso(actor, viaje);

      const perdidos = Number.isInteger(desdeSecuencia)
        ? await repositorio.listarTransiciones({ viajeId, desdeSecuencia })
        : [];

      return {
        viaje: viaje.aPublico(),
        // La posición va en el snapshot y nunca en el replay. Es acá donde un cliente que
        // reconecta recupera dónde está el conductor, en lugar de recibir un historial de
        // posiciones viejas que ya no dicen nada (ADR 8, decisión 5).
        posicionConductor: await posicionDelConductor(viaje),
        perdidos: perdidos.map((transicion) => transicion.aEvento()),
        cancelar: busEventos.suscribir(viajeId, escucha),
      };
    },

    /**
     * VC-1, VC-2 y VC-4. Cotiza la incorporación de un acompañante sin crear recursos:
     * devuelve desvío, demora y precio antes de que el cliente confirme.
     */
    async cotizarIncorporacion({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      const origen = puntoCompartido(datos.origen, 'origen');
      const destino = puntoCompartido(datos.destino, 'destino');

      const { compatibilidad, cantidadPasajeros } = await validarIncorporacion({
        actor, viaje, origen, destino,
      });
      const precio = await cotizarCompartido({ viaje, cantidadPasajeros, compatibilidad });

      return {
        cotizacion: {
          ...precio,
          cantidadPasajeros,
          capacidadPasajeros: viaje.capacidadPasajeros,
          lugaresDisponibles: Math.max(0, viaje.capacidadPasajeros - cantidadPasajeros),
        },
      };
    },

    /**
     * VC-3, VC-5 y VC-6. La verificación de capacidad y estado se repite dentro del
     * repositorio, bajo el bloqueo de la fila del viaje: dos incorporaciones simultáneas no
     * pueden ocupar el mismo último lugar (Q-4) ni entrar con el viaje ya en curso (Q-5).
     */
    async incorporarPasajero({ actor, viajeId, datos }) {
      const viaje = await viajeRequerido(viajeId);
      const origen = puntoCompartido(datos.origen, 'origen');
      const destino = puntoCompartido(datos.destino, 'destino');

      const { compatibilidad, cantidadPasajeros } = await validarIncorporacion({
        actor, viaje, origen, destino,
      });
      const precio = await cotizarCompartido({ viaje, cantidadPasajeros, compatibilidad });

      const instante = ahora();
      const pasajero = new PasajeroViaje({
        id: randomUUID(),
        viajeId: viaje.id,
        clienteUsuarioId: actor.id,
        origen,
        destino,
        estado: 'activo',
        desvioMetros: compatibilidad.desvioMetros,
        demoraSegundos: compatibilidad.demoraSegundos,
        precio: {
          importe: precio.importe,
          moneda: precio.moneda,
          origen: precio.origen,
          reglaReparto: precio.reglaReparto,
          detalle: precio.detalle,
        },
        incorporadoEn: instante,
        creadoEn: instante,
        actualizadoEn: instante,
      });

      const resultado = await repositorio.incorporarPasajero({
        viajeId: viaje.id,
        pasajero,
        capacidadMaxima: viaje.capacidadPasajeros,
      });

      if (!resultado?.pasajero) {
        conflictoIncorporacion(resultado?.motivo);
      }

      await registrar({
        viaje,
        tipo: 'pasajero_incorporado',
        estadoAnterior: viaje.estado,
        estadoNuevo: viaje.estado,
        actor,
        datos: {
          pasajeroId: resultado.pasajero.id,
          clienteUsuarioId: actor.id,
          desvioMetros: compatibilidad.desvioMetros,
          demoraSegundos: compatibilidad.demoraSegundos,
          precio: resultado.pasajero.precio,
        },
      });

      return { pasajero: resultado.pasajero.aPublico() };
    },

    /** VC-7. Lista al pasajero principal y a los acompañantes activos del viaje. */
    async listarPasajeros({ actor, viajeId }) {
      const viaje = await viajeRequerido(viajeId);
      await exigirAcceso(actor, viaje);

      const pasajeros = await repositorio.listarPasajeros({ viajeId: viaje.id });
      const activos = pasajeros.filter((pasajero) => pasajero.estado === 'activo').length;
      return {
        capacidadPasajeros: viaje.capacidadPasajeros,
        lugaresDisponibles: viaje.estaActivo()
          ? Math.max(0, viaje.capacidadPasajeros - (1 + activos))
          : 0,
        pasajeros: [
          pasajeroPrincipal(viaje),
          ...pasajeros.map((pasajero) => pasajero.aPublico()),
        ],
      };
    },

    /** Puerto de lectura para M2: historial de viajes del cliente (RF-2.5). */
    async listarHistorialCliente({ clienteUsuarioId, limite = LIMITE_HISTORIAL, desplazamiento = 0 }) {
      return repositorio.listarPorCliente({ clienteUsuarioId, limite, desplazamiento });
    },

    /**
     * Panel de operación (GET /operador/viajes). Sólo operadores y administradores, y la
     * regla vive acá además del router: el rol nunca se delega al frontend. M6 pagina,
     * cuenta y ordena dentro de su propio esquema; no consulta `despacho` ni ningún otro.
     *
     * El orden es `creadoEn DESC` con `id DESC` como desempate estable, de modo que un
     * desplazamiento no repita ni salte filas. `total` cuenta todos los viajes que cumplen
     * el filtro, no sólo la página, y `siguienteCursor` es el desplazamiento siguiente en
     * texto. Los ítems son la vista pública del viaje: no se arma una segunda proyección ni
     * se expone el hash del código de inicio (RF-6.4).
     *
     * `clienteUsuarioId` incluye al pasajero principal y a los acompañantes activos o
     * históricos, igual que el historial del cliente.
     */
    async listarViajesOperacion({
      actor, estado = 'activo', conductorUsuarioId, clienteUsuarioId, limite, cursor,
    }) {
      exigirPersonal(actor);
      const estados = estadoDeOperacion(estado);
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);

      const { viajes, total } = await repositorio.listarOperacion({
        estados,
        conductorUsuarioId: conductorUsuarioId ?? null,
        clienteUsuarioId: clienteUsuarioId ?? null,
        limite: limiteNumerico,
        desplazamiento,
      });

      return {
        viajes: viajes.map((viaje) => viaje.aPublico()),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },
  };
}
