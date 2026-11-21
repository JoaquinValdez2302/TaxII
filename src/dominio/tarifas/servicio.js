import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion, ErrorDeDominio, ErrorDeValidacion, ErrorNoEncontrado,
} from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import {
  Cotizacion, ESTADO_METODO_PAGO_ACTIVO, MetodoPago, ORIGEN_TARIFAS, ParametrosTarifa,
  REGLA_REPARTO_PARTES_IGUALES, TIPO_METODO_PAGO_SIMULADO,
} from './modelos.js';
import {
  accesibleTarifa, aliasMetodoPago, cantidadPasajerosTarifa, centavosADecimal,
  datosTokenizado, desglosePublico, parametrosDesdeDatos, pasajerosTarifa, plazasTarifa,
  predeterminadoMetodoPago, puntoTarifa, recorridoValido, repartirEnCentavos, rutaTarifa,
  tipoVehiculoTarifa, ttlValido,
} from './valores.js';

/**
 * M7 — Tarifas, cortes 1a, 1b y 2: parámetros persistidos, cotizaciones, precios que consume
 * M6 y medios de pago simulados de los pasajeros (RF-7.2).
 *
 * No hay pasarela real, órdenes de pago, cobros, reintegros ni liquidaciones en este corte.
 * Los tokens son opacos y el tokenizador los convierte en una referencia no sensible: ni el
 * token ni un PAN/CVV se persisten, se devuelven o se registran. Todos los cálculos se hacen
 * en centavos enteros para no acumular errores de punto flotante; la vista pública los
 * convierte a importes con dos decimales.
 *
 * `servicioMapas` es el puerto compartido de M4, no el servicio de ubicación: M7 sólo necesita
 * `estimarRuta` y usarlo directo evita agregar la arista M7 → M4 al ciclo de composición.
 */
export function crearServicioTarifas({
  repositorio,
  repositorioMetodosPago,
  tokenizador,
  servicioMapas,
  reloj,
  cotizacionTtlMs,
}) {
  if (!repositorio) throw new TypeError('crearServicioTarifas requiere un repositorio.');
  if (!reloj) throw new TypeError('crearServicioTarifas requiere un reloj.');
  const ttl = ttlValido(cotizacionTtlMs);

  const ahora = () => reloj.ahora();

  function noDisponible(mensaje) {
    throw new ErrorDeDominio({
      codigo: 'TARIFA_NO_DISPONIBLE',
      mensaje,
      estadoHttp: 503,
    });
  }

  /**
   * Los medios de pago se agregaron en el corte 2. La inyección es opcional para no romper
   * a los consumidores que sólo usan el puerto `ServicioTarifas` de precios; si falta, las
   * operaciones de medios de pago responden `503` en vez de romper el arranque.
   */
  function repositorioDeMetodosPago() {
    if (!repositorioMetodosPago) {
      noDisponible('Los medios de pago no están disponibles.');
    }
    return repositorioMetodosPago;
  }

  function tokenizadorRequerido() {
    if (!tokenizador || typeof tokenizador.tokenizar !== 'function') {
      noDisponible('No hay tokenizador de pagos disponible.');
    }
    return tokenizador;
  }

  function exigirPasajero(actor, mensaje) {
    if (actor?.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion('ROL_INSUFICIENTE', mensaje);
    }
  }

  /**
   * Busca un método activo y verifica la pertenencia en el dominio. Un método inexistente o
   * eliminado responde `404`; uno de otro usuario, `403`. El orden importa: no se revela la
   * existencia de un método ajeno ya eliminado.
   */
  async function metodoPagoDelActor({ actor, metodoId }, mensajeRol) {
    exigirPasajero(actor, mensajeRol);
    const metodos = repositorioDeMetodosPago();
    const metodo = await metodos.buscarPorId(metodoId);
    if (!metodo || metodo.estado !== ESTADO_METODO_PAGO_ACTIVO) {
      throw new ErrorNoEncontrado('METODO_PAGO_NO_ENCONTRADO', 'El método de pago no existe.');
    }
    if (metodo.usuarioId !== actor.id) {
      throw new ErrorDeAutorizacion(
        'METODO_PAGO_AJENO',
        'El método de pago pertenece a otro usuario.',
      );
    }
    return { metodos, metodo };
  }

  async function parametrosVigentes() {
    const parametros = await repositorio.obtenerVigentes();
    if (!parametros) {
      noDisponible('No hay parámetros tarifarios vigentes.');
    }
    return parametros;
  }

  async function estimarRuta(origen, destino) {
    if (!servicioMapas || typeof servicioMapas.estimarRuta !== 'function') {
      noDisponible('No hay servicio de mapas disponible para cotizar la tarifa.');
    }
    const estimacion = await servicioMapas.estimarRuta({ origen, destino });
    try {
      return rutaTarifa(estimacion);
    } catch {
      noDisponible('El servicio de mapas no devolvió una ruta válida.');
    }
  }

  /**
   * Fórmula única de la tarifa de viaje:
   * `total = max(minimo, base + round(porKm * km) + round(porMinuto * min))`.
   * La tarifa base actúa como mínimo, y cada término se redondea una sola vez al centavo.
   */
  function desgloseCalculado(parametros, ruta) {
    const kilometros = ruta.distanciaMetros / 1_000;
    const minutos = ruta.duracionSegundos / 60;
    const porDistanciaCentavos = Math.round(parametros.viajePorKmCentavos * kilometros);
    const porTiempoCentavos = Math.round(parametros.viajePorMinutoCentavos * minutos);
    const subtotalCentavos =
      parametros.viajeBaseCentavos + porDistanciaCentavos + porTiempoCentavos;
    const minimoCentavos = parametros.viajeBaseCentavos;
    const totalCentavos = Math.max(minimoCentavos, subtotalCentavos);

    return {
      kilometros: Math.round(kilometros * 100) / 100,
      minutos: Math.round(minutos * 100) / 100,
      baseCentavos: parametros.viajeBaseCentavos,
      porKmCentavos: parametros.viajePorKmCentavos,
      porMinutoCentavos: parametros.viajePorMinutoCentavos,
      porDistanciaCentavos,
      porTiempoCentavos,
      subtotalCentavos,
      minimoCentavos,
      totalCentavos,
      versionParametros: parametros.version,
    };
  }

  function rutaRecorrida(viaje) {
    const recorrido = viaje?.recorrido;
    if (!recorrido) {
      throw new ErrorDeValidacion('DATO_TARIFA_INVALIDO', 'El viaje no tiene un recorrido registrado.', [
        { campo: 'recorrido', mensaje: 'La tarifa final se calcula con la distancia y duración informadas al finalizar.' },
      ]);
    }
    return rutaTarifa({
      distanciaMetros: recorrido.distanciaMetros,
      duracionSegundos: recorrido.duracionSegundos,
    });
  }

  function usuarioRequerido(usuarioId) {
    if (typeof usuarioId !== 'string' || usuarioId.trim().length === 0) {
      throw new ErrorDeValidacion('DATO_TARIFA_INVALIDO', 'Los datos de la tarifa no son válidos.', [
        { campo: 'usuarioId', mensaje: 'Debe indicar el usuario que cotiza.' },
      ]);
    }
    return usuarioId;
  }

  async function calcularCotizacion({ usuarioId, datos }) {
    const duenio = usuarioRequerido(usuarioId);
    const origen = puntoTarifa(datos?.origen, 'origen');
    const destino = puntoTarifa(datos?.destino, 'destino');
    recorridoValido({ origen, destino });
    const tipoVehiculo = tipoVehiculoTarifa(datos?.tipoVehiculo);
    const plazas = plazasTarifa(datos?.plazas, tipoVehiculo);
    const accesible = accesibleTarifa(datos?.accesible);

    const parametros = await parametrosVigentes();
    const ruta = await estimarRuta(origen, destino);
    const desglose = desgloseCalculado(parametros, ruta);

    const instante = ahora();
    const cotizacion = new Cotizacion({
      id: randomUUID(),
      usuarioId: duenio,
      origen,
      destino,
      tipoVehiculo,
      plazas,
      accesible,
      distanciaMetros: ruta.distanciaMetros,
      duracionSegundos: ruta.duracionSegundos,
      totalCentavos: desglose.totalCentavos,
      moneda: parametros.moneda,
      desglose,
      reglaReparto: REGLA_REPARTO_PARTES_IGUALES,
      parametrosId: parametros.id,
      versionParametros: parametros.version,
      expiraEn: new Date(instante.getTime() + ttl),
      creadoEn: instante,
    });

    await repositorio.guardarCotizacion(cotizacion);
    return { cotizacion: cotizacion.aPublico() };
  }

  return {
    /** Vista pública de la versión vigente; 503 si no hay ninguna. */
    async obtenerParametros() {
      const parametros = await parametrosVigentes();
      return { parametros: parametros.aPublico() };
    },

    /**
     * Reemplazo administrativo (RF-7.1). La versión anterior queda cerrada y la nueva se
     * inserta con `version + 1`; la regla de rol se verifica acá, no sólo en la futura ruta.
     */
    async reemplazarParametros({ actor, datos }) {
      if (actor?.rol !== ROLES.ADMINISTRADOR) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un administrador para cambiar los parámetros tarifarios.',
        );
      }

      const vigentes = await repositorio.obtenerVigentes();
      const valores = parametrosDesdeDatos(datos);
      const instante = ahora();
      const parametros = new ParametrosTarifa({
        id: randomUUID(),
        version: (vigentes?.version ?? 0) + 1,
        vigenteDesde: instante,
        vigenteHasta: null,
        ...valores,
        creadoEn: instante,
        creadoPor: actor.id,
      });

      const guardados = await repositorio.crearParametros(parametros);
      return { parametros: guardados.aPublico() };
    },

    /** Cotización interna ya autorizada por el llamador; persiste con vencimiento. */
    calcularCotizacion,

    /** Cotización pública: exige rol `pasajero` y usa el actor como dueño. */
    async cotizarViaje({ actor, datos }) {
      if (actor?.rol !== ROLES.PASAJERO) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere el rol de pasajero para cotizar un viaje.',
        );
      }
      return calcularCotizacion({ usuarioId: actor.id, datos });
    },

    /** Sólo el dueño puede leer una cotización; el recurso ajeno no se revela. */
    async obtenerCotizacion({ actor, cotizacionId }) {
      const cotizacion = await repositorio.buscarCotizacion(cotizacionId);
      if (!cotizacion) {
        throw new ErrorNoEncontrado('COTIZACION_NO_ENCONTRADA', 'La cotización no existe.');
      }
      if (cotizacion.usuarioId !== actor?.id) {
        throw new ErrorDeAutorizacion('COTIZACION_AJENA', 'La cotización pertenece a otro usuario.');
      }

      const instante = ahora();
      return {
        cotizacion: {
          ...cotizacion.aPublico(),
          expirada: new Date(cotizacion.expiraEn).getTime() <= instante.getTime(),
        },
      };
    },

    /**
     * Tarifa final con el recorrido real (RF-7.1). Es cálculo puro: no persiste el cobro ni
     * liquida al conductor. El reparto usa centavos y el último pasajero absorbe el residuo.
     */
    async calcularTarifaFinal({ viaje, pasajeros }) {
      const parametros = await parametrosVigentes();
      const ruta = rutaRecorrida(viaje);
      const ids = pasajerosTarifa(pasajeros);
      const desglose = desgloseCalculado(parametros, ruta);
      const partes = repartirEnCentavos(desglose.totalCentavos, ids.length)
        .map((importeCentavos, indice) => ({
          usuarioId: ids[indice],
          importeCentavos,
        }));

      return {
        importe: centavosADecimal(desglose.totalCentavos),
        moneda: parametros.moneda,
        origen: ORIGEN_TARIFAS,
        reglaReparto: REGLA_REPARTO_PARTES_IGUALES,
        parametrosId: parametros.id,
        versionParametros: parametros.version,
        desglose: desglosePublico(desglose),
        partes,
      };
    },

    /**
     * Precio del cargo de cancelación (RF-7.4, sólo el cálculo). M6 ya decidió si corresponde;
     * acá se aplican la base, el costo por kilómetro estimado y el tope de la versión vigente.
     */
    async calcularCargoCancelacion({ viaje, motivo }) {
      const parametros = await parametrosVigentes();
      const distancia = Number(viaje?.estimacion?.distanciaMetros);
      const kilometros = Number.isFinite(distancia) && distancia > 0 ? distancia / 1_000 : 0;
      const brutoCentavos =
        parametros.cargoCancelacionBaseCentavos +
        Math.round(parametros.cargoCancelacionPorKmCentavos * kilometros);
      const totalCentavos = Math.min(
        brutoCentavos,
        parametros.cargoCancelacionMaximoCentavos,
      );

      return {
        importe: centavosADecimal(totalCentavos),
        moneda: parametros.moneda,
        origen: ORIGEN_TARIFAS,
        detalle: {
          versionParametros: parametros.version,
          base: centavosADecimal(parametros.cargoCancelacionBaseCentavos),
          porKm: centavosADecimal(parametros.cargoCancelacionPorKmCentavos),
          kilometrosEstimados: Math.round(kilometros * 100) / 100,
          tope: centavosADecimal(parametros.cargoCancelacionMaximoCentavos),
          motivo,
        },
      };
    },

    /**
     * Precio estimado por pasajero de la variante C (VC-4, ADR 9, adenda M7). Es una
     * estimación: el reparto exacto con residuo al último pasajero se aplica al cerrar el
     * viaje en `calcularTarifaFinal`.
     */
    async estimarViajeCompartido({ ruta, cantidadPasajeros }) {
      const parametros = await parametrosVigentes();
      const recorrido = rutaTarifa(ruta);
      const pasajeros = cantidadPasajerosTarifa(cantidadPasajeros);
      const desglose = desgloseCalculado(parametros, recorrido);
      const importeCentavos = Math.round(desglose.totalCentavos / pasajeros);

      return {
        importe: centavosADecimal(importeCentavos),
        moneda: parametros.moneda,
        origen: ORIGEN_TARIFAS,
        reglaReparto: REGLA_REPARTO_PARTES_IGUALES,
        detalle: {
          versionParametros: parametros.version,
          totalEstimado: centavosADecimal(desglose.totalCentavos),
          importePorPasajero: centavosADecimal(importeCentavos),
          cantidadPasajeros: pasajeros,
          base: centavosADecimal(parametros.viajeBaseCentavos),
          porKm: centavosADecimal(parametros.viajePorKmCentavos),
          porMinuto: centavosADecimal(parametros.viajePorMinutoCentavos),
          kilometrosEstimados: desglose.kilometros,
          minutosEstimados: desglose.minutos,
        },
      };
    },

    /**
     * RF-7.2 — Alta de un medio de pago simulado. El token nunca se persiste ni se devuelve:
     * el tokenizador produce una referencia opaca y la marca y los últimos cuatro dígitos.
     * El repositorio decide si es el primero activo para marcarlo predeterminado y aplica
     * el tope de `MAXIMO_METODOS_PAGO`.
     */
    async registrarMetodoPago({ actor, datos }) {
      exigirPasajero(
        actor,
        'Se requiere el rol de pasajero para registrar un método de pago.',
      );
      const metodos = repositorioDeMetodosPago();
      const token = datos?.token;
      if (typeof token !== 'string' || token.trim().length === 0) {
        throw new ErrorDeValidacion('METODO_PAGO_INVALIDO', 'El token de pago no es válido.');
      }
      const alias = aliasMetodoPago(datos?.alias, { opcional: true });
      const tokenizado = datosTokenizado(
        await tokenizadorRequerido().tokenizar({ token }),
      );
      const instante = ahora();

      const metodo = new MetodoPago({
        id: randomUUID(),
        usuarioId: actor.id,
        tipo: TIPO_METODO_PAGO_SIMULADO,
        marca: tokenizado.marca,
        ultimos4: tokenizado.ultimos4,
        // Referencia tokenizada; el token original no entra al repositorio.
        token: tokenizado.referencia,
        alias,
        predeterminado: false,
        estado: ESTADO_METODO_PAGO_ACTIVO,
        creadoEn: instante,
        actualizadoEn: instante,
      });

      const guardado = await metodos.crear(metodo);
      return { metodo: guardado.aPublico() };
    },

    /** Lista sólo los métodos activos del actor, del más nuevo al más viejo. */
    async listarMetodosPago({ actor }) {
      exigirPasajero(
        actor,
        'Se requiere el rol de pasajero para consultar los métodos de pago.',
      );
      const metodos = await repositorioDeMetodosPago().listarActivosPorUsuario(actor.id);
      return { metodos: metodos.map((metodo) => metodo.aPublico()) };
    },

    /**
     * Cambia el alias y/o el estado predeterminado. Marcar uno como predeterminado quita
     * el anterior de forma atómica en el repositorio; desmarcarlo permite que el pasajero
     * quede sin método predeterminado, pero nunca con dos.
     */
    async actualizarMetodoPago({ actor, metodoId, datos }) {
      const { metodos, metodo } = await metodoPagoDelActor(
        { actor, metodoId },
        'Se requiere el rol de pasajero para actualizar un método de pago.',
      );

      const alias = datos?.alias === undefined
        ? undefined
        : aliasMetodoPago(datos.alias);
      const predeterminado = datos?.predeterminado === undefined
        ? undefined
        : predeterminadoMetodoPago(datos.predeterminado);

      if (alias === undefined && predeterminado === undefined) {
        throw new ErrorDeValidacion(
          'METODO_PAGO_INVALIDO',
          'Debe indicar el alias o si es el método predeterminado.',
          [{ campo: 'datos', mensaje: 'Enviar al menos un campo: alias o predeterminado.' }],
        );
      }

      const instante = ahora();

      if (predeterminado === true) {
        if (alias !== undefined) {
          await metodos.actualizar(new MetodoPago({
            ...metodo,
            alias,
            actualizadoEn: instante,
          }));
        }
        const marcado = await metodos.marcarPredeterminado({
          usuarioId: actor.id,
          metodoId: metodo.id,
          ahora: instante,
        });
        if (!marcado) {
          throw new ErrorNoEncontrado(
            'METODO_PAGO_NO_ENCONTRADO',
            'El método de pago no existe.',
          );
        }
        return { metodo: marcado.aPublico() };
      }

      const guardado = await metodos.actualizar(new MetodoPago({
        ...metodo,
        alias: alias === undefined ? metodo.alias : alias,
        predeterminado:
          predeterminado === undefined ? metodo.predeterminado : predeterminado,
        actualizadoEn: instante,
      }));
      if (!guardado) {
        throw new ErrorNoEncontrado('METODO_PAGO_NO_ENCONTRADO', 'El método de pago no existe.');
      }
      return { metodo: guardado.aPublico() };
    },

    /**
     * Borrado lógico: la fila queda con `estado = 'eliminado'` y sin ser predeterminada,
     * para que una orden futura conserve la referencia por identificador.
     */
    async eliminarMetodoPago({ actor, metodoId }) {
      const { metodos, metodo } = await metodoPagoDelActor(
        { actor, metodoId },
        'Se requiere el rol de pasajero para eliminar un método de pago.',
      );
      const eliminado = await metodos.eliminar({ id: metodo.id, ahora: ahora() });
      if (!eliminado) {
        throw new ErrorNoEncontrado('METODO_PAGO_NO_ENCONTRADO', 'El método de pago no existe.');
      }
    },
  };
}
