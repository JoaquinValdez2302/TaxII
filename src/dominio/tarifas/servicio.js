import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion, ErrorDeConflicto, ErrorDeDominio, ErrorDeValidacion,
  ErrorNoEncontrado,
} from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import { desplazamientoDeCursor, limiteDePagina } from '../paginacion.js';
import {
  Cotizacion, ESTADO_LIQUIDACION_PENDIENTE, ESTADO_METODO_PAGO_ACTIVO, ESTADO_ORDEN_CAPTURADA,
  ESTADO_ORDEN_PENDIENTE, ESTADO_OPERACION_APROBADA, ESTADO_OPERACION_CAPTURADA,
  ESTADO_OPERACION_RECHAZADA, ESTADOS_LIQUIDACION, ESTADOS_ORDEN, ESTADOS_ORDEN_REINTEGRABLES,
  LineaLiquidacion, Liquidacion, MetodoPago, MOTIVO_CAPTURA_NO_DISPONIBLE, MOTIVO_PAGO_RECHAZADO,
  MOTIVO_SIN_METODO_PAGO, OperacionPago, OrdenCobro, ORIGEN_TARIFAS, ParametrosTarifa,
  REGLA_REPARTO_PARTES_IGUALES, TIPO_METODO_PAGO_SIMULADO, TIPO_OPERACION_AUTORIZACION,
  TIPO_OPERACION_CAPTURA, TIPO_OPERACION_RECHAZO, TIPO_ORDEN_CANCELACION, TIPO_ORDEN_VIAJE,
  TIPOS_ORDEN,
} from './modelos.js';
import {
  accesibleTarifa, aliasMetodoPago, cantidadPasajerosTarifa, centavosADecimal,
  comisionYNeto, datosTokenizado, desglosePublico, importeReintegroCentavos, motivoReintegro,
  netoLiquidadoCentavos, parametrosDesdeDatos, pasajerosTarifa, periodoLiquidacion, plazasTarifa,
  predeterminadoMetodoPago, puntoTarifa, recorridoValido, repartirEnCentavos, rutaTarifa,
  tipoVehiculoTarifa, ttlValido,
} from './valores.js';

/**
 * Saldo reintegrable de una orden: lo capturado menos lo ya reintegrado. Nunca es negativo,
 * aunque una fila inconsistente llegue con `reintegradoCentavos` mayor al importe.
 */
function reintegrableCentavos(orden) {
  return Math.max(0, orden.importeCentavos - (orden.reintegradoCentavos ?? 0));
}

const FECHA_ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;
const UUID_FILTRO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function filtroInvalido(campo, mensaje) {
  throw new ErrorDeValidacion('DATOS_INVALIDOS', 'Los filtros de órdenes no son válidos.', [
    { campo, mensaje },
  ]);
}

/**
 * Los filtros del historial administrativo llegan por query string. Zod ya los valida en el
 * borde HTTP; el dominio repite la regla para que un consumidor interno no pueda pedir un
 * estado inexistente ni una fecha que no sea un día real en formato `AAAA-MM-DD`.
 */
function estadoFiltro(valor) {
  if (valor === undefined || valor === null) return null;
  if (!ESTADOS_ORDEN.includes(valor)) {
    filtroInvalido('estado', `Valores permitidos: ${ESTADOS_ORDEN.join(', ')}.`);
  }
  return valor;
}

function tipoFiltro(valor) {
  if (valor === undefined || valor === null) return null;
  if (!TIPOS_ORDEN.includes(valor)) {
    filtroInvalido('tipo', `Valores permitidos: ${TIPOS_ORDEN.join(', ')}.`);
  }
  return valor;
}

function uuidFiltro(valor, campo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || !UUID_FILTRO.test(valor)) {
    filtroInvalido(campo, 'Debe ser un UUID.');
  }
  return valor;
}

function diaFiltro(valor, campo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || !FECHA_ISO_DIA.test(valor)) {
    filtroInvalido(campo, 'Debe ser una fecha en formato AAAA-MM-DD.');
  }
  const instante = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== valor) {
    filtroInvalido(campo, 'Debe ser una fecha real en formato AAAA-MM-DD.');
  }
  return valor;
}

function filtroLiquidacionInvalido(campo, mensaje) {
  throw new ErrorDeValidacion(
    'DATOS_INVALIDOS',
    'Los filtros de liquidaciones no son válidos.',
    [{ campo, mensaje }],
  );
}

function estadoLiquidacionFiltro(valor) {
  if (valor === undefined || valor === null) return null;
  if (!ESTADOS_LIQUIDACION.includes(valor)) {
    filtroLiquidacionInvalido(
      'estado',
      `Valores permitidos: ${ESTADOS_LIQUIDACION.join(', ')}.`,
    );
  }
  return valor;
}

function uuidLiquidacionFiltro(valor, campo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || !UUID_FILTRO.test(valor)) {
    filtroLiquidacionInvalido(campo, 'Debe ser un UUID.');
  }
  return valor;
}

function diaLiquidacionFiltro(valor, campo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || !FECHA_ISO_DIA.test(valor)) {
    filtroLiquidacionInvalido(campo, 'Debe ser una fecha en formato AAAA-MM-DD.');
  }
  const instante = new Date(`${valor}T00:00:00.000Z`);
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== valor) {
    filtroLiquidacionInvalido(campo, 'Debe ser una fecha real en formato AAAA-MM-DD.');
  }
  return valor;
}

function conductorDeLiquidacion(valor) {
  if (typeof valor !== 'string' || !UUID_FILTRO.test(valor)) {
    throw new ErrorDeValidacion(
      'DATO_TARIFA_INVALIDO',
      'Los datos de la liquidación no son válidos.',
      [{ campo: 'conductorUsuarioId', mensaje: 'Debe ser un UUID.' }],
    );
  }
  return valor;
}

/**
 * Línea de liquidación de una orden, en centavos enteros. El bruto descuenta el reintegro
 * acumulado y la comisión es la diferencia exacta contra el neto proporcional, de modo que
 * `comision + neto = bruto` en cada línea (ADR 11, adenda del corte 5).
 */
function lineaLiquidacion({ liquidacionId, orden, instante }) {
  const reintegradoCentavos = orden.reintegradoCentavos ?? 0;
  const brutoCentavos = orden.importeCentavos - reintegradoCentavos;
  const netoCentavos = netoLiquidadoCentavos({
    importeCentavos: orden.importeCentavos,
    netoCentavos: orden.netoCentavos ?? 0,
    reintegradoCentavos,
  });
  return new LineaLiquidacion({
    id: randomUUID(),
    liquidacionId,
    ordenId: orden.id,
    viajeId: orden.viajeId ?? null,
    importeCentavos: brutoCentavos,
    comisionCentavos: brutoCentavos - netoCentavos,
    netoCentavos,
    moneda: orden.moneda,
    capturadoEn: orden.capturadoEn,
    creadoEn: instante,
    // Dato interno: el adaptador lo compara con la fila bloqueada antes de escribir.
    reintegradoCentavos,
  });
}

function sinOrdenesLiquidables() {
  throw new ErrorDeConflicto(
    'SIN_ORDENES_LIQUIDABLES',
    'El período no tiene órdenes de viaje liquidables para el conductor.',
  );
}

/**
 * Fórmula única del cargo de cancelación (RF-7.4): base más el costo del kilómetro estimado,
 * acotado por el tope de la versión vigente. La comparten la cotización pura y el registro
 * como orden, de modo que el importe que ve M6 y el que se cobra no pueden divergir.
 */
function cargoCancelacionCalculado(parametros, viaje, motivo) {
  const distancia = Number(viaje?.estimacion?.distanciaMetros);
  const kilometros = Number.isFinite(distancia) && distancia > 0 ? distancia / 1_000 : 0;
  const brutoCentavos =
    parametros.cargoCancelacionBaseCentavos +
    Math.round(parametros.cargoCancelacionPorKmCentavos * kilometros);
  const totalCentavos = Math.min(brutoCentavos, parametros.cargoCancelacionMaximoCentavos);

  return {
    totalCentavos,
    detalle: {
      versionParametros: parametros.version,
      base: centavosADecimal(parametros.cargoCancelacionBaseCentavos),
      porKm: centavosADecimal(parametros.cargoCancelacionPorKmCentavos),
      kilometrosEstimados: Math.round(kilometros * 100) / 100,
      tope: centavosADecimal(parametros.cargoCancelacionMaximoCentavos),
      motivo,
    },
  };
}

/**
 * M7 — Tarifas, cortes 1a, 1b, 2, 3a, 3b, 4a y 5a: parámetros persistidos, cotizaciones,
 * precios que consume M6, medios de pago simulados (RF-7.2), órdenes de cobro con autorización
 * y captura simuladas (RF-7.3 y RF-7.6), cargo de cancelación como orden (RF-7.4), reintegros
 * totales o parciales (RF-7.5) y liquidaciones al conductor (RF-7.8, dominio y persistencia).
 *
 * No hay pasarela real ni red. La pasarela simulada es determinista e idempotente por orden,
 * y el tokenizador convierte los tokens opacos en una referencia no sensible: ni el token ni
 * un PAN/CVV se persisten, se devuelven o se registran. Todos los cálculos se hacen en
 * centavos enteros; la vista pública los convierte a importes con dos decimales.
 *
 * La finalización del viaje (M6) no depende de este servicio: M6 llama a
 * `registrarTarifaFinal` y absorbe cualquier error, de modo que el viaje queda finalizado
 * aunque M7 o la pasarela no estén disponibles. La orden se puede reintentar con
 * `pagarOrden`. Lo mismo vale para la cancelación: M6 llama a `registrarCargoCancelacion` y,
 * si falla, cancela igual con `origen: 'no-disponible'`.
 *
 * `servicioMapas` es el puerto compartido de M4, no el servicio de ubicación: M7 sólo necesita
 * `estimarRuta` y usarlo directo evita agregar la arista M7 → M4 al ciclo de composición.
 */
export function crearServicioTarifas({
  repositorio,
  repositorioMetodosPago,
  repositorioOrdenes,
  repositorioLiquidaciones,
  tokenizador,
  pasarelaPagos,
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

  function repositorioDeOrdenes() {
    if (!repositorioOrdenes) {
      noDisponible('Las órdenes de cobro no están disponibles.');
    }
    return repositorioOrdenes;
  }

  /**
   * Las liquidaciones al conductor (RF-7.8) se agregaron en el corte 5a. Igual que las
   * órdenes, la inyección es opcional: un consumidor que sólo usa los precios de M7 sigue
   * arrancando, y las operaciones de liquidación responden `503` en vez de romper.
   */
  function repositorioDeLiquidaciones() {
    if (!repositorioLiquidaciones) {
      noDisponible('Las liquidaciones al conductor no están disponibles.');
    }
    return repositorioLiquidaciones;
  }

  function pasarelaDePagos() {
    if (!pasarelaPagos || typeof pasarelaPagos.autorizar !== 'function' ||
      typeof pasarelaPagos.capturar !== 'function') {
      noDisponible('No hay una pasarela de pagos disponible.');
    }
    return pasarelaPagos;
  }

  function esPersonal(actor) {
    return [ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor?.rol);
  }

  /** Método predeterminado activo del pagador, o `null`: sin método no se intenta cobrar. */
  async function metodoPredeterminadoOpcional(usuarioId) {
    if (!repositorioMetodosPago) return null;
    const metodos = await repositorioMetodosPago.listarActivosPorUsuario(usuarioId);
    return metodos.find((metodo) => metodo.predeterminado) ?? null;
  }

  /**
   * `pagarOrden` exige un método: si el pagador no indicó uno, se usa el predeterminado y,
   * si no existe, la operación responde `409 SIN_METODO_PAGO` en vez de inventarlo.
   */
  async function metodoPredeterminadoDelActor(actor) {
    exigirPasajero(actor, 'Se requiere el rol de pasajero para pagar una orden.');
    const metodo = await metodoPredeterminadoOpcional(actor.id);
    if (!metodo) {
      throw new ErrorDeConflicto(
        'SIN_METODO_PAGO',
        'El pasajero no tiene un método de pago predeterminado activo.',
      );
    }
    return metodo;
  }

  function operacionDePago({
    orden, tipo, estado, referencia, datos = {}, actorUsuarioId = null, instante,
  }) {
    return new OperacionPago({
      id: randomUUID(),
      ordenId: orden.id,
      tipo,
      estado,
      importeCentavos: orden.importeCentavos,
      moneda: orden.moneda,
      referencia,
      datos,
      ocurridoEn: instante,
      actorUsuarioId,
    });
  }

  /**
   * Actualiza una orden que sigue `pendiente`: motivo del último intento y, si corresponde,
   * el método usado y las operaciones del historial en la misma transacción del adaptador.
   * El `UPDATE ... WHERE estado = 'pendiente'` evita pisar una captura concurrente.
   */
  async function actualizarOrdenPendiente({
    orden, motivo, metodoPagoId = orden.metodoPagoId, operaciones = [], instante,
  }) {
    const actualizada = await repositorioDeOrdenes().actualizar(new OrdenCobro({
      ...orden,
      motivoEstado: motivo,
      metodoPagoId,
      actualizadoEn: instante,
    }), { desdeEstado: ESTADO_ORDEN_PENDIENTE, operaciones });
    return actualizada ?? await repositorioDeOrdenes().buscar(orden.id) ?? orden;
  }

  /**
   * Autoriza y captura una orden fuera de la transacción de base. La pasarela es simulada y
   * determinista: repetir el intento con la misma orden devuelve las mismas referencias.
   *
   * Un rechazo no es terminal: la orden sigue `pendiente` con `motivoEstado = PAGO_RECHAZADO`
   * y se registra una operación `rechazo` con referencia determinista, de modo que el
   * historial no se duplica al reintentar (RF-7.6).
   */
  async function intentarCobro({ orden, metodo, actorUsuarioId = null }) {
    const pasarela = pasarelaDePagos();
    let autorizacion;
    try {
      autorizacion = await pasarela.autorizar({ orden, metodo });
    } catch {
      // Una pasarela caída se trata como rechazo recuperable, no como caída del viaje.
      autorizacion = { estado: 'rechazada', motivo: 'PASARELA_NO_DISPONIBLE' };
    }

    if (autorizacion?.estado !== 'autorizada') {
      const instante = ahora();
      const motivo = autorizacion?.motivo ?? MOTIVO_PAGO_RECHAZADO;
      const rechazo = operacionDePago({
        orden,
        tipo: TIPO_OPERACION_RECHAZO,
        estado: ESTADO_OPERACION_RECHAZADA,
        referencia: `sim-rechazo-${orden.id}`,
        datos: { motivo },
        actorUsuarioId,
        instante,
      });
      const actualizada = await actualizarOrdenPendiente({
        orden,
        motivo: MOTIVO_PAGO_RECHAZADO,
        metodoPagoId: metodo.id,
        operaciones: [rechazo],
        instante,
      });
      return { orden: actualizada, capturada: false, rechazada: true, motivo };
    }

    let captura;
    try {
      captura = await pasarela.capturar({ orden, autorizacion });
    } catch {
      captura = null;
    }

    const instante = ahora();
    const autorizacionRegistrada = operacionDePago({
      orden,
      tipo: TIPO_OPERACION_AUTORIZACION,
      estado: ESTADO_OPERACION_APROBADA,
      referencia: autorizacion.referencia,
      actorUsuarioId,
      instante,
    });

    if (captura?.estado !== 'capturada') {
      // La autorización existió pero no se pudo capturar: queda `autorizada` para conciliar.
      // La pasarela simulada no recorre este camino en el flujo normal.
      const actualizada = await repositorioDeOrdenes().actualizar(new OrdenCobro({
        ...orden,
        estado: 'autorizada',
        metodoPagoId: metodo.id,
        motivoEstado: MOTIVO_CAPTURA_NO_DISPONIBLE,
        actualizadoEn: instante,
      }), {
        desdeEstado: ESTADO_ORDEN_PENDIENTE,
        operaciones: [autorizacionRegistrada],
      });
      return {
        orden: actualizada ?? await repositorioDeOrdenes().buscar(orden.id) ?? orden,
        capturada: false,
        rechazada: false,
        falloCaptura: true,
        motivo: captura?.motivo ?? MOTIVO_CAPTURA_NO_DISPONIBLE,
      };
    }

    const parametros = await parametrosVigentes();
    const { comisionCentavos, netoCentavos } = comisionYNeto(
      orden.importeCentavos,
      parametros.comisionPct,
    );
    const capturaRegistrada = operacionDePago({
      orden,
      tipo: TIPO_OPERACION_CAPTURA,
      estado: ESTADO_OPERACION_CAPTURADA,
      referencia: captura.referencia,
      actorUsuarioId,
      instante,
    });

    const actualizada = await repositorioDeOrdenes().actualizar(new OrdenCobro({
      ...orden,
      estado: ESTADO_ORDEN_CAPTURADA,
      comisionCentavos,
      netoCentavos,
      metodoPagoId: metodo.id,
      motivoEstado: null,
      capturadoEn: instante,
      actualizadoEn: instante,
    }), {
      desdeEstado: ESTADO_ORDEN_PENDIENTE,
      operaciones: [autorizacionRegistrada, capturaRegistrada],
    });

    if (!actualizada) {
      // Otra petición capturó la misma orden: se devuelve la fila vigente sin duplicar
      // operaciones. El `UPDATE` condicional es la única sección crítica.
      const actual = await repositorioDeOrdenes().buscar(orden.id);
      return {
        orden: actual ?? orden,
        capturada: actual?.estado === ESTADO_ORDEN_CAPTURADA,
        rechazada: false,
        motivo: null,
      };
    }

    return { orden: actualizada, capturada: true, rechazada: false, motivo: null };
  }

  /**
   * Intento automático al cerrar el viaje: sólo si el pagador tiene un método predeterminado
   * activo. Si no lo tiene, la orden queda `pendiente` con `SIN_METODO_PAGO` y se reintenta
   * con `pagarOrden`.
   */
  async function intentarCobroAutomatico(orden) {
    const metodo = await metodoPredeterminadoOpcional(orden.usuarioId);
    if (!metodo) {
      return actualizarOrdenPendiente({
        orden,
        motivo: MOTIVO_SIN_METODO_PAGO,
        instante: ahora(),
      });
    }
    const resultado = await intentarCobro({ orden, metodo });
    return resultado.orden;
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

  /**
   * Tarifa final con el recorrido real (RF-7.1). Es cálculo puro: no persiste el cobro ni
   * liquida al conductor. El reparto usa centavos y el último pasajero absorbe el residuo.
   */
  async function calcularTarifaFinal({ viaje, pasajeros }) {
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
    calcularTarifaFinal,

    /**
     * RF-7.3 y RF-7.6 — puerto interno que M6 llama al finalizar el viaje. Calcula la tarifa
     * final con el recorrido real, crea **una orden por pagador** de forma idempotente
     * (`viajeId + usuarioId + tipo`) y, si el pagador tiene método predeterminado activo,
     * autoriza y captura en la pasarela simulada.
     *
     * No lanza por un rechazo: la orden queda `pendiente` con `PAGO_RECHAZADO` y puede
     * reintentarse con `pagarOrden`. Tampoco lanza si el pagador no tiene método: queda
     * `SIN_METODO_PAGO`. M6 absorbe cualquier error inesperado, de modo que el viaje igual
     * queda finalizado; la conciliación es volver a llamar a este método o pagar la orden.
     */
    async registrarTarifaFinal({ viaje, pasajeros }) {
      const ordenes = repositorioDeOrdenes();
      // Falla temprano si la pasarela no está configurada: M6 lo registra y no finaliza mal.
      pasarelaDePagos();

      if (typeof viaje?.id !== 'string' || viaje.id.trim().length === 0) {
        throw new ErrorDeValidacion(
          'DATO_TARIFA_INVALIDO',
          'Los datos de la tarifa no son válidos.',
          [{ campo: 'viaje.id', mensaje: 'Debe indicar el viaje que se va a cobrar.' }],
        );
      }

      const tarifa = await calcularTarifaFinal({ viaje, pasajeros });
      const totalCentavos = tarifa.partes.reduce(
        (total, parte) => total + parte.importeCentavos,
        0,
      );
      const instante = ahora();
      const registradas = [];

      for (const parte of tarifa.partes) {
        const creada = await ordenes.crearSiFalta(new OrdenCobro({
          id: randomUUID(),
          usuarioId: parte.usuarioId,
          conductorUsuarioId: viaje.conductorUsuarioId ?? null,
          viajeId: viaje.id,
          reservaId: viaje.reservaId ?? null,
          cotizacionId: viaje.cotizacionId ?? null,
          tipo: TIPO_ORDEN_VIAJE,
          estado: ESTADO_ORDEN_PENDIENTE,
          importeCentavos: parte.importeCentavos,
          moneda: tarifa.moneda,
          comisionCentavos: null,
          netoCentavos: null,
          reintegradoCentavos: 0,
          metodoPagoId: null,
          reglaReparto: tarifa.reglaReparto,
          detalle: {
            versionParametros: tarifa.versionParametros,
            parametrosId: tarifa.parametrosId,
            reglaReparto: tarifa.reglaReparto,
            desglose: tarifa.desglose,
            importeCentavos: parte.importeCentavos,
            totalCentavos,
            cantidadPasajeros: tarifa.partes.length,
          },
          motivoEstado: null,
          creadoEn: instante,
          actualizadoEn: instante,
          capturadoEn: null,
        }));

        if (!creada) {
          noDisponible('No se pudo registrar la orden de cobro del viaje.');
        }

        // Una orden ya capturada (reintento idempotente) no se vuelve a cobrar.
        if (creada.estado === ESTADO_ORDEN_PENDIENTE) {
          registradas.push(await intentarCobroAutomatico(creada));
        } else {
          registradas.push(creada);
        }
      }

      return {
        ordenes: registradas.map((orden) => orden.aPublico()),
        total: centavosADecimal(totalCentavos),
        moneda: tarifa.moneda,
        versionParametros: tarifa.versionParametros,
      };
    },

    /**
     * RF-7.3 — pago de una orden pendiente por su pagador. Sólo el dueño de la orden puede
     * pagarla; el conductor y el personal de operación sólo la leen. Si ya está `capturada`
     * se devuelve sin cambios (idempotencia). Un rechazo responde `402 PAGO_RECHAZADO` y
     * deja la orden `pendiente`; el método puede cambiarse y reintentarse.
     */
    async pagarOrden({ actor, ordenId, metodoPagoId }) {
      const ordenes = repositorioDeOrdenes();
      const orden = await ordenes.buscar(ordenId);
      if (!orden) {
        throw new ErrorNoEncontrado('ORDEN_NO_ENCONTRADA', 'La orden de cobro no existe.');
      }
      if (orden.usuarioId !== actor?.id) {
        throw new ErrorDeAutorizacion(
          'ORDEN_AJENA',
          'La orden de cobro pertenece a otro usuario.',
        );
      }
      if (orden.estado === ESTADO_ORDEN_CAPTURADA) {
        return { orden: orden.aPublico() };
      }
      if (orden.estado !== ESTADO_ORDEN_PENDIENTE) {
        throw new ErrorDeConflicto(
          'ORDEN_NO_PAGABLE',
          `Una orden en estado ${orden.estado} no admite un nuevo cobro.`,
        );
      }

      let metodo;
      if (metodoPagoId === undefined || metodoPagoId === null) {
        metodo = await metodoPredeterminadoDelActor(actor);
      } else {
        // La pertenencia y el estado activo se validan en el dominio, no en la ruta.
        ({ metodo } = await metodoPagoDelActor(
          { actor, metodoId: metodoPagoId },
          'Se requiere el rol de pasajero para pagar una orden.',
        ));
      }

      const resultado = await intentarCobro({ orden, metodo, actorUsuarioId: actor.id });
      if (resultado.rechazada) {
        throw new ErrorDeDominio({
          codigo: 'PAGO_RECHAZADO',
          mensaje: 'El pago fue rechazado. La orden sigue pendiente para reintentar.',
          estadoHttp: 402,
          detalles: [{ campo: 'pago', mensaje: resultado.motivo }],
        });
      }
      if (resultado.falloCaptura) {
        throw new ErrorDeDominio({
          codigo: 'PAGO_NO_CAPTURADO',
          mensaje: 'La autorización se registró pero la captura no se pudo completar.',
          estadoHttp: 502,
          detalles: [{ campo: 'pago', mensaje: resultado.motivo }],
        });
      }
      return { orden: resultado.orden.aPublico() };
    },

    /**
     * Lectura de una orden con su historial de operaciones (corte 3b). Pagador, conductor del
     * viaje y personal de operación; cualquier otro usuario recibe `403 ORDEN_AJENA` y una
     * orden inexistente `404 ORDEN_NO_ENCONTRADA`.
     *
     * Las operaciones se leen después de autorizar, para no cargar el historial de una orden
     * ajena, y salen por `aPublico()`: nunca exponen `datos` ni `actorUsuarioId`.
     */
    async obtenerOrden({ actor, ordenId }) {
      const ordenes = repositorioDeOrdenes();
      const orden = await ordenes.buscar(ordenId);
      if (!orden) {
        throw new ErrorNoEncontrado('ORDEN_NO_ENCONTRADA', 'La orden de cobro no existe.');
      }
      const autorizado = orden.usuarioId === actor?.id ||
        orden.conductorUsuarioId === actor?.id ||
        esPersonal(actor);
      if (!autorizado) {
        throw new ErrorDeAutorizacion(
          'ORDEN_AJENA',
          'La orden de cobro pertenece a otro usuario.',
        );
      }

      const operaciones = await ordenes.listarOperaciones(orden.id);
      return {
        orden: orden.aPublico(),
        operaciones: operaciones.map((operacion) => operacion.aPublico()),
      };
    },

    /**
     * Resumen interno de una orden para el módulo de notificaciones (M8): resuelve al dueño
     * sin un actor autenticado, porque los eventos de pago del outbox (captura, rechazo,
     * reintegro) no llevan `usuarioId` y el consumidor M8 no tiene sesión. Es lectura pura:
     * no expone `detalle`, métodos de pago ni operaciones, y `null` si la orden no existe.
     */
    async obtenerResumenOrden({ ordenId }) {
      const orden = await repositorioDeOrdenes().buscar(ordenId);
      if (!orden) {
        return null;
      }
      return {
        ordenId: orden.id,
        usuarioId: orden.usuarioId,
        conductorUsuarioId: orden.conductorUsuarioId ?? null,
        viajeId: orden.viajeId ?? null,
        tipo: orden.tipo,
        estado: orden.estado,
        importe: centavosADecimal(orden.importeCentavos),
        moneda: orden.moneda,
        creadoEn: orden.creadoEn,
      };
    },

    /**
     * Historial de pagos del pasajero autenticado (RF-7.7 parcial). Sólo sus órdenes, orden
     * `creadoEn DESC, id DESC`, cursor-desplazamiento y total. El inicio del historial
     * financiero completo corresponde a los cortes siguientes.
     */
    async listarPagosDeUsuario({ actor, limite, cursor }) {
      exigirPasajero(
        actor,
        'Se requiere el rol de pasajero para consultar sus pagos.',
      );
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);
      const { ordenes, total } = await repositorioDeOrdenes().listarPorUsuario({
        usuarioId: actor.id,
        limite: limiteNumerico,
        desplazamiento,
      });

      return {
        ordenes: ordenes.map((orden) => orden.aPublico()),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /**
     * Historial financiero administrativo (RF-7.7, corte 4b). Operadores y administradores
     * pueden listar todas las órdenes, sin filtrar por dueño, con filtros opcionales por
     * estado, tipo, pagador, viaje y ventana de fechas. El orden es `creadoEn DESC, id DESC`
     * con cursor-desplazamiento y `total` de todas las coincidencias, no sólo de la página.
     *
     * `desde` y `hasta` son días ISO (`AAAA-MM-DD`) y la ventana es inclusiva en UTC: `desde`
     * compara contra el inicio del día y `hasta` contra el inicio del día siguiente. Las
     * fechas se validan acá además de en Zod para que un consumidor interno no pueda saltear
     * la regla.
     */
    async listarOrdenesAdministracion({
      actor, estado, tipo, usuarioId, viajeId, desde, hasta, limite, cursor,
    }) {
      if (!esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un operador o un administrador para consultar las órdenes.',
        );
      }

      const estadoValidado = estadoFiltro(estado);
      const tipoValidado = tipoFiltro(tipo);
      const usuarioValidado = uuidFiltro(usuarioId, 'usuarioId');
      const viajeValidado = uuidFiltro(viajeId, 'viajeId');
      const desdeValidado = diaFiltro(desde, 'desde');
      const hastaValidado = diaFiltro(hasta, 'hasta');
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);

      const { ordenes, total } = await repositorioDeOrdenes().listarAdministracion({
        estado: estadoValidado,
        tipo: tipoValidado,
        usuarioId: usuarioValidado,
        viajeId: viajeValidado,
        desde: desdeValidado,
        hasta: hastaValidado,
        limite: limiteNumerico,
        desplazamiento,
      });

      return {
        ordenes: ordenes.map((orden) => orden.aPublico()),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /**
     * Órdenes de un viaje para el pagador, el conductor o el personal, con un resumen de la
     * tarifa (corte 3b). Si el viaje no tiene órdenes, el personal recibe una lista vacía
     * **sin** `tarifa` — no hay importe que resumir — y cualquier otro usuario `404`: no se
     * revela la existencia de viajes ajenos.
     *
     * `tarifa.importe` es la suma de las partes en centavos convertida a decimal, y
     * `versionParametros` sale del `detalle` interno de la primera orden: el resumen no repite
     * el desglose ni el identificador de la versión de parámetros.
     */
    async listarOrdenesDeViaje({ actor, viajeId }) {
      const ordenes = await repositorioDeOrdenes().listarPorViaje({ viajeId });
      if (ordenes.length === 0) {
        if (esPersonal(actor)) {
          return { viajeId, ordenes: [] };
        }
        throw new ErrorNoEncontrado(
          'ORDEN_NO_ENCONTRADA',
          'El viaje no tiene órdenes de cobro.',
        );
      }

      const autorizado = esPersonal(actor) || ordenes.some(
        (orden) => orden.usuarioId === actor?.id || orden.conductorUsuarioId === actor?.id,
      );
      if (!autorizado) {
        throw new ErrorDeAutorizacion(
          'ORDEN_AJENA',
          'Las órdenes de cobro pertenecen a otro usuario.',
        );
      }

      const totalCentavos = ordenes.reduce(
        (total, orden) => total + orden.importeCentavos,
        0,
      );
      return {
        viajeId,
        tarifa: {
          importe: centavosADecimal(totalCentavos),
          moneda: ordenes[0].moneda,
          reglaReparto: ordenes[0].reglaReparto,
          versionParametros: ordenes[0].detalle?.versionParametros ?? null,
          cantidadPasajeros: ordenes.length,
        },
        ordenes: ordenes.map((orden) => orden.aPublico()),
      };
    },

    /**
     * Precio del cargo de cancelación (RF-7.4, sólo el cálculo). M6 ya decidió si corresponde;
     * acá se aplican la base, el costo por kilómetro estimado y el tope de la versión vigente.
     * Se conserva para la cotización pura y por compatibilidad: no persiste ni cobra nada.
     */
    async calcularCargoCancelacion({ viaje, motivo }) {
      const parametros = await parametrosVigentes();
      const { totalCentavos, detalle } = cargoCancelacionCalculado(parametros, viaje, motivo);

      return {
        importe: centavosADecimal(totalCentavos),
        moneda: parametros.moneda,
        origen: ORIGEN_TARIFAS,
        detalle,
      };
    },

    /**
     * RF-7.4 — registra el cargo de cancelación como una orden de cobro.
     *
     * M6 decide si corresponde (ADR 8); acá se calcula el importe con la misma fórmula y el
     * mismo tope que `calcularCargoCancelacion` y se crea **una orden por viaje, pagador y
     * tipo** de forma idempotente (`viajeId + clienteUsuarioId + 'cancelacion'`). La orden no
     * tiene conductor (`conductorUsuarioId` nulo): un cargo de cancelación no se liquida.
     *
     * Si el pagador tiene un método predeterminado activo se autoriza y captura en la pasarela
     * simulada, igual que la tarifa final; si no lo tiene, la orden queda `pendiente` con
     * `SIN_METODO_PAGO`, y un rechazo la deja `pendiente` con `PAGO_RECHAZADO`. Repetir la
     * llamada devuelve la orden existente sin volver a cobrar. Sólo un error de infraestructura
     * o de parámetros lanza (`503 TARIFA_NO_DISPONIBLE`); M6 lo absorbe para no impedir la
     * cancelación del viaje.
     */
    async registrarCargoCancelacion({ viaje, motivo }) {
      const ordenes = repositorioDeOrdenes();
      // Falla temprano si la pasarela no está configurada, igual que `registrarTarifaFinal`:
      // una orden de cancelación que nunca podría capturarse es un error de composición.
      pasarelaDePagos();

      if (typeof viaje?.id !== 'string' || viaje.id.trim().length === 0) {
        throw new ErrorDeValidacion(
          'DATO_TARIFA_INVALIDO',
          'Los datos de la tarifa no son válidos.',
          [{ campo: 'viaje.id', mensaje: 'Debe indicar el viaje cancelado.' }],
        );
      }
      if (typeof viaje?.clienteUsuarioId !== 'string' ||
        viaje.clienteUsuarioId.trim().length === 0) {
        throw new ErrorDeValidacion(
          'DATO_TARIFA_INVALIDO',
          'Los datos de la tarifa no son válidos.',
          [{ campo: 'viaje.clienteUsuarioId', mensaje: 'Debe indicar el pagador del cargo.' }],
        );
      }

      const parametros = await parametrosVigentes();
      const { totalCentavos, detalle } = cargoCancelacionCalculado(parametros, viaje, motivo);
      const instante = ahora();
      const nueva = new OrdenCobro({
        id: randomUUID(),
        usuarioId: viaje.clienteUsuarioId,
        // Sin conductor no hay liquidación: no hubo servicio que repartir.
        conductorUsuarioId: null,
        viajeId: viaje.id,
        reservaId: viaje.reservaId ?? null,
        cotizacionId: viaje.cotizacionId ?? null,
        tipo: TIPO_ORDEN_CANCELACION,
        estado: ESTADO_ORDEN_PENDIENTE,
        importeCentavos: totalCentavos,
        moneda: parametros.moneda,
        comisionCentavos: null,
        netoCentavos: null,
        reintegradoCentavos: 0,
        metodoPagoId: null,
        reglaReparto: REGLA_REPARTO_PARTES_IGUALES,
        detalle: {
          parametrosId: parametros.id,
          reglaReparto: REGLA_REPARTO_PARTES_IGUALES,
          ...detalle,
        },
        motivoEstado: null,
        creadoEn: instante,
        actualizadoEn: instante,
        capturadoEn: null,
      });

      const creada = await ordenes.crearSiFalta(nueva);
      if (!creada) {
        noDisponible('No se pudo registrar el cargo de cancelación.');
      }

      // Replay: la orden ya existía, se devuelve tal cual y no se vuelve a cobrar. Sólo se
      // intenta el cobro cuando la fila es la recién creada.
      let orden = creada;
      if (creada.id === nueva.id && creada.estado === ESTADO_ORDEN_PENDIENTE) {
        orden = await intentarCobroAutomatico(creada);
      }

      return {
        importe: centavosADecimal(orden.importeCentavos),
        moneda: orden.moneda,
        origen: ORIGEN_TARIFAS,
        ordenId: orden.id,
        estado: orden.estado,
        detalle,
      };
    },

    /**
     * RF-7.5 — reintegro total o parcial de una orden capturada.
     *
     * Sólo operadores y administradores; el rol se verifica acá, no sólo en la ruta del corte
     * 4b. Una orden inexistente responde `404 ORDEN_NO_ENCONTRADA`; una pendiente, autorizada,
     * cancelada o ya reintegrada por completo, `409 ORDEN_NO_REINTEGRABLE`. El importe debe ser
     * positivo y no superar el saldo reintegrable (`importeCentavos - reintegradoCentavos`):
     * pasarse responde `409 REINTEGRO_INVALIDO`.
     *
     * La referencia `sim-ref-<uuid>` la genera el dominio: la pasarela simulada sólo modela
     * autorización y captura, así que un reintegro es un evento contable con referencia
     * propia. No hay llamada de red ni reintegro real. La sección crítica (bloqueo de la fila
     * más revalidación del saldo) vive en `RepositorioOrdenes.reintegrar`, de modo que dos
     * reintegros concurrentes con claves distintas no pueden superar lo capturado.
     */
    async reintegrarOrden({ actor, ordenId, importe, motivo }) {
      if (!esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un operador o un administrador para reintegrar una orden.',
        );
      }
      if (typeof ordenId !== 'string' || ordenId.trim().length === 0) {
        throw new ErrorDeValidacion(
          'DATO_TARIFA_INVALIDO',
          'Los datos de la tarifa no son válidos.',
          [{ campo: 'ordenId', mensaje: 'Debe indicar la orden que se va a reintegrar.' }],
        );
      }

      const ordenes = repositorioDeOrdenes();
      const orden = await ordenes.buscar(ordenId);
      if (!orden) {
        throw new ErrorNoEncontrado('ORDEN_NO_ENCONTRADA', 'La orden de cobro no existe.');
      }
      // Una orden ya liquidada al conductor no se reintegra: la liquidación se calculó con lo
      // efectivamente capturado y devolver dinero después dejaría el asiento inconsistente.
      // El adaptador vuelve a comprobarlo dentro de su transacción; esta lectura temprana sólo
      // evita llegar a la sección crítica con una orden que ya pertenece a una liquidación.
      if (repositorioLiquidaciones) {
        const enLiquidacion = await repositorioLiquidaciones.buscarLiquidacionDeOrden(orden.id);
        if (enLiquidacion) {
          throw new ErrorDeConflicto(
            'ORDEN_EN_LIQUIDACION',
            'La orden de cobro ya pertenece a una liquidación al conductor.',
          );
        }
      }
      if (!ESTADOS_ORDEN_REINTEGRABLES.includes(orden.estado)) {
        throw new ErrorDeConflicto(
          'ORDEN_NO_REINTEGRABLE',
          `Una orden en estado ${orden.estado} no admite un reintegro.`,
        );
      }

      const importeCentavos = importeReintegroCentavos(importe);
      const razon = motivoReintegro(motivo);
      const reintegrable = reintegrableCentavos(orden);
      if (importeCentavos > reintegrable) {
        throw new ErrorDeConflicto(
          'REINTEGRO_INVALIDO',
          `El importe supera el saldo reintegrable de ${
            centavosADecimal(reintegrable)
          } ${orden.moneda}.`,
        );
      }

      const resultado = await ordenes.reintegrar({
        ordenId: orden.id,
        importeCentavos,
        motivo: razon,
        actorUsuarioId: actor.id,
        referencia: `sim-ref-${randomUUID()}`,
        ahora: ahora(),
      });

      if (!resultado) {
        // Otra operación cambió la orden entre la lectura y el bloqueo: se responde con el
        // estado vigente en vez de inventar un reintegro que no se registró.
        const actual = await ordenes.buscar(orden.id);
        if (!actual) {
          throw new ErrorNoEncontrado('ORDEN_NO_ENCONTRADA', 'La orden de cobro no existe.');
        }
        if (!ESTADOS_ORDEN_REINTEGRABLES.includes(actual.estado)) {
          throw new ErrorDeConflicto(
            'ORDEN_NO_REINTEGRABLE',
            `Una orden en estado ${actual.estado} no admite un reintegro.`,
          );
        }
        throw new ErrorDeConflicto(
          'REINTEGRO_INVALIDO',
          `El importe supera el saldo reintegrable de ${
            centavosADecimal(reintegrableCentavos(actual))
          } ${actual.moneda}.`,
        );
      }

      return {
        orden: resultado.orden.aPublico(),
        operacion: resultado.operacion.aPublico(),
      };
    },

    /**
     * RF-7.8 — crea la liquidación de un conductor para un período **inclusivo** en UTC.
     *
     * Sólo operadores y administradores. Se toman las órdenes `tipo = 'viaje'`, capturadas o
     * parcialmente reintegradas, del conductor, con `capturado_en` dentro de `desde`..`hasta`
     * que todavía no pertenecen a otra liquidación. Todas deben compartir moneda
     * (`MONEDA_INCONSISTENTE`, 409). Sin candidatos —o con todos sus brutos en cero— responde
     * `SIN_ORDENES_LIQUIDABLES` (409).
     *
     * La clave de negocio `(conductor, desde, hasta)` es idempotente: repetir la llamada
     * devuelve la liquidación existente con `creada: false` **sin recalcular** aunque hayan
     * aparecido órdenes nuevas. Otro período que se solape con uno existente del mismo
     * conductor responde `PERIODO_SOLAPADO` (409). El adaptador es la garantía real de ambas
     * reglas; acá se consulta antes sólo para no recalcular un replay.
     *
     * Devolver `creada` permite al corte 5b distinguir si la respuesta HTTP corresponde a un
     * alta (`201`) o a la repetición idempotente de una clave existente (`200`).
     */
    async crearLiquidacion({ actor, conductorUsuarioId, desde, hasta }) {
      if (!esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un operador o un administrador para crear una liquidación.',
        );
      }
      const conductor = conductorDeLiquidacion(conductorUsuarioId);
      const periodo = periodoLiquidacion(desde, hasta);
      const liquidaciones = repositorioDeLiquidaciones();

      const existente = await liquidaciones.buscarPorClave({
        conductorUsuarioId: conductor,
        desde: periodo.desde,
        hasta: periodo.hasta,
      });
      if (existente) {
        const lineas = await liquidaciones.listarLineas(existente.id);
        return {
          liquidacion: existente.aPublico(),
          lineas: lineas.map((linea) => linea.aPublico()),
          creada: false,
        };
      }

      const ordenes = await liquidaciones.listarLiquidables({
        conductorUsuarioId: conductor,
        ...periodo,
      });
      if (ordenes.length === 0) sinOrdenesLiquidables();
      if (new Set(ordenes.map((orden) => orden.moneda)).size > 1) {
        throw new ErrorDeConflicto(
          'MONEDA_INCONSISTENTE',
          'Las órdenes del período no comparten la misma moneda.',
        );
      }

      const instante = ahora();
      const id = randomUUID();
      const lineas = ordenes
        .map((orden) => lineaLiquidacion({ liquidacionId: id, orden, instante }))
        // Una orden cuyo reintegro agotó el bruto no aporta nada a la liquidación.
        .filter((linea) => linea.importeCentavos > 0);
      if (lineas.length === 0) sinOrdenesLiquidables();

      const totalBrutoCentavos = lineas.reduce(
        (total, linea) => total + linea.importeCentavos,
        0,
      );
      const comisionCentavos = lineas.reduce(
        (total, linea) => total + linea.comisionCentavos,
        0,
      );
      const totalNetoCentavos = lineas.reduce(
        (total, linea) => total + linea.netoCentavos,
        0,
      );

      const liquidacion = new Liquidacion({
        id,
        conductorUsuarioId: conductor,
        desde: periodo.desde,
        hasta: periodo.hasta,
        estado: ESTADO_LIQUIDACION_PENDIENTE,
        moneda: lineas[0].moneda,
        totalBrutoCentavos,
        comisionCentavos,
        totalNetoCentavos,
        cantidadOrdenes: lineas.length,
        referencia: null,
        creadoPor: actor.id,
        creadoEn: instante,
        actualizadoEn: instante,
        liquidadaEn: null,
        liquidadaPor: null,
      });

      // El adaptador vuelve a verificar la clave, el solapamiento y cada orden bajo bloqueo;
      // si otra petición ganó la carrera, devuelve su liquidación con `creada: false`.
      const resultado = await liquidaciones.crearSiFalta({ liquidacion, lineas });
      return {
        liquidacion: resultado.liquidacion.aPublico(),
        lineas: resultado.lineas.map((linea) => linea.aPublico()),
        creada: resultado.creada,
      };
    },

    /**
     * Detalle de una liquidación con sus líneas públicas en `ordenes`. El conductor dueño y el
     * personal de operación pueden leerla; cualquier otro usuario recibe `403 LIQUIDACION_AJENA`
     * y una liquidación inexistente, `404 LIQUIDACION_NO_ENCONTRADA`.
     */
    async obtenerLiquidacion({ actor, liquidacionId }) {
      const liquidaciones = repositorioDeLiquidaciones();
      const liquidacion = await liquidaciones.buscar(liquidacionId);
      if (!liquidacion) {
        throw new ErrorNoEncontrado(
          'LIQUIDACION_NO_ENCONTRADA',
          'La liquidación no existe.',
        );
      }
      const autorizado = liquidacion.conductorUsuarioId === actor?.id || esPersonal(actor);
      if (!autorizado) {
        throw new ErrorDeAutorizacion(
          'LIQUIDACION_AJENA',
          'La liquidación pertenece a otro conductor.',
        );
      }

      const lineas = await liquidaciones.listarLineas(liquidacion.id);
      return {
        liquidacion: liquidacion.aPublico(),
        ordenes: lineas.map((linea) => linea.aPublico()),
      };
    },

    /**
     * Liquidaciones propias del conductor autenticado: sólo rol `chofer`. Orden estable
     * `desde DESC, creadoEn DESC, id DESC` —primero el período más reciente— con
     * cursor-desplazamiento y `total` de todas las liquidaciones, no sólo de la página.
     */
    async listarLiquidacionesDeConductor({ actor, limite, cursor }) {
      if (actor?.rol !== ROLES.CHOFER) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere el rol de chofer para consultar sus liquidaciones.',
        );
      }
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);
      const { liquidaciones, total } =
        await repositorioDeLiquidaciones().listarPorConductor({
          conductorUsuarioId: actor.id,
          limite: limiteNumerico,
          desplazamiento,
        });

      return {
        liquidaciones: liquidaciones.map((liquidacion) => liquidacion.aPublico()),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /**
     * Historial administrativo de liquidaciones (RF-7.8, corte 5b). Sólo operadores y
     * administradores. `conductorUsuarioId` y `estado` filtran por conductor y por estado;
     * `desde`/`hasta` son días `AAAA-MM-DD` inclusivos en UTC sobre `creado_en`, la misma
     * semántica que el historial administrativo de órdenes. Orden
     * `desde DESC, creadoEn DESC, id DESC` y `total` de todas las coincidencias.
     */
    async listarLiquidacionesAdministracion({
      actor, conductorUsuarioId, estado, desde, hasta, limite, cursor,
    }) {
      if (!esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un operador o un administrador para consultar las liquidaciones.',
        );
      }
      const conductorValidado = uuidLiquidacionFiltro(
        conductorUsuarioId,
        'conductorUsuarioId',
      );
      const estadoValidado = estadoLiquidacionFiltro(estado);
      const desdeValidado = diaLiquidacionFiltro(desde, 'desde');
      const hastaValidado = diaLiquidacionFiltro(hasta, 'hasta');
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);

      const { liquidaciones, total } =
        await repositorioDeLiquidaciones().listarAdministracion({
          conductorUsuarioId: conductorValidado,
          estado: estadoValidado,
          desde: desdeValidado,
          hasta: hastaValidado,
          limite: limiteNumerico,
          desplazamiento,
        });

      return {
        liquidaciones: liquidaciones.map((liquidacion) => liquidacion.aPublico()),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /**
     * RF-7.8 — pago **simulado** de una liquidación pendiente. Escribe
     * `referencia = 'sim-liq-<liquidacionId>'`, `liquidadaEn` y `liquidadaPor`, y pasa el
     * estado a `liquidada`. No hay transferencia ni pasarela real.
     *
     * Es idempotente: pagar una liquidación ya `liquidada` la devuelve sin cambios, con la
     * misma referencia y fecha. El `UPDATE ... WHERE estado = 'pendiente'` del adaptador deja
     * que dos pagos concurrentes terminen ambos con la misma fila.
     */
    async liquidarLiquidacion({ actor, liquidacionId }) {
      if (!esPersonal(actor)) {
        throw new ErrorDeAutorizacion(
          'ROL_INSUFICIENTE',
          'Se requiere un operador o un administrador para pagar una liquidación.',
        );
      }
      const liquidaciones = repositorioDeLiquidaciones();
      const liquidacion = await liquidaciones.buscar(liquidacionId);
      if (!liquidacion) {
        throw new ErrorNoEncontrado(
          'LIQUIDACION_NO_ENCONTRADA',
          'La liquidación no existe.',
        );
      }

      const actualizada = await liquidaciones.marcarLiquidada({
        liquidacionId: liquidacion.id,
        referencia: `sim-liq-${liquidacion.id}`,
        actorUsuarioId: actor.id,
        ahora: ahora(),
      });
      return { liquidacion: (actualizada ?? liquidacion).aPublico() };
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
