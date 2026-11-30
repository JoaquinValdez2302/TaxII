import { cargarEntorno } from './config/entorno.js';
import { crearAutenticar } from './infra/http/middlewares/autenticar.js';
import { crearLimitadorTasa } from './infra/http/middlewares/limitadorTasa.js';
import { crearApp } from './infra/http/app.js';
import { crearPool } from './infra/db/pool.js';
import { crearRepositorioUsuariosPg } from './infra/db/identidad/repositorioUsuariosPg.js';
import { crearRepositorioSesionesPg } from './infra/db/identidad/repositorioSesionesPg.js';
import { crearRepositorioRecuperacionPg } from './infra/db/identidad/repositorioRecuperacionPg.js';
import { crearRepositorioIdempotenciaPg } from './infra/db/idempotencia/repositorioIdempotenciaPg.js';
import { crearRepositorioClientesPg } from './infra/db/clientes/repositorioClientesPg.js';
import { crearRepositorioDireccionesPg } from './infra/db/clientes/repositorioDireccionesPg.js';
import { crearRepositorioPreferenciasPg } from './infra/db/clientes/repositorioPreferenciasPg.js';
import { crearRepositorioCalificacionesPg } from './infra/db/clientes/repositorioCalificacionesPg.js';
import { crearRepositorioConductoresPg } from './infra/db/conductores/repositorioConductoresPg.js';
import { crearRepositorioUbicacionesPg } from './infra/db/ubicacion/repositorioUbicacionesPg.js';
import { crearRepositorioDespachoPg } from './infra/db/despacho/repositorioDespachoPg.js';
import { crearRepositorioViajesPg } from './infra/db/viajes/repositorioViajesPg.js';
import { crearRepositorioTarifasPg } from './infra/db/tarifas/repositorioTarifasPg.js';
import { crearRepositorioMetodosPagoPg } from './infra/db/tarifas/repositorioMetodosPagoPg.js';
import { crearRepositorioOrdenesPg } from './infra/db/tarifas/repositorioOrdenesPg.js';
import { crearRepositorioLiquidacionesPg } from './infra/db/tarifas/repositorioLiquidacionesPg.js';
import { crearRepositorioUsuariosMemoria } from './infra/memoria/identidad/repositorioUsuariosMemoria.js';
import { crearRepositorioSesionesMemoria } from './infra/memoria/identidad/repositorioSesionesMemoria.js';
import { crearRepositorioRecuperacionMemoria } from './infra/memoria/identidad/repositorioRecuperacionMemoria.js';
import { crearRepositorioIdempotenciaMemoria } from './infra/memoria/idempotencia/repositorioIdempotenciaMemoria.js';
import { crearRepositorioClientesMemoria } from './infra/memoria/clientes/repositorioClientesMemoria.js';
import { crearRepositorioDireccionesMemoria } from './infra/memoria/clientes/repositorioDireccionesMemoria.js';
import { crearRepositorioPreferenciasMemoria } from './infra/memoria/clientes/repositorioPreferenciasMemoria.js';
import { crearRepositorioCalificacionesMemoria } from './infra/memoria/clientes/repositorioCalificacionesMemoria.js';
import { crearRepositorioConductoresMemoria } from './infra/memoria/conductores/repositorioConductoresMemoria.js';
import { crearRepositorioUbicacionesMemoria } from './infra/memoria/ubicacion/repositorioUbicacionesMemoria.js';
import { crearRepositorioDespachoMemoria } from './infra/memoria/despacho/repositorioDespachoMemoria.js';
import { crearRepositorioViajesMemoria } from './infra/memoria/viajes/repositorioViajesMemoria.js';
import { crearRepositorioTarifasMemoria } from './infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioMetodosPagoMemoria } from './infra/memoria/tarifas/repositorioMetodosPagoMemoria.js';
import { crearRepositorioOrdenesMemoria } from './infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { crearRepositorioLiquidacionesMemoria } from './infra/memoria/tarifas/repositorioLiquidacionesMemoria.js';
import { crearServicioMapasFalso } from './infra/memoria/mapas/servicioMapasFalso.js';
import { crearServicioMapasHaversine } from './infra/externos/mapas/servicioMapasHaversine.js';
import { crearLimpiezaUbicacion } from './infra/ubicacion/limpieza.js';
import { crearRepositorioUbicacionesLotes } from './infra/ubicacion/repositorioUbicacionesLotes.js';
import { crearVencimientosDespacho } from './infra/despacho/vencimientos.js';
import { logger } from './infra/observabilidad/logger.js';
import { instrumentarCasos } from './infra/observabilidad/instrumentarCasos.js';
import { crearNotificadorLog, crearNotificadorMemoria } from './infra/memoria/notificadorMemoria.js';
import { crearServicioIdentidad } from './infra/clientes/servicioIdentidad.js';
import { crearServicioViajesNoDisponible } from './infra/clientes/servicioViajesNoDisponible.js';
import {
  crearServicioViajes,
  crearServicioViajesDiferido,
} from './infra/viajes/servicioViajes.js';
import { crearBusEventosMemoria } from './infra/viajes/busEventosMemoria.js';
import { parametrosTarifaDesdeEntorno } from './infra/tarifas/parametrosDeEntorno.js';
import { crearTokenizadorSimulado } from './infra/tarifas/tokenizadorSimulado.js';
import { crearPasarelaPagosSimulada } from './infra/tarifas/pasarelaPagosSimulada.js';
import { relojSistema } from './infra/relojSistema.js';
import { sembrarUsuariosEnRepositorio } from './infra/semilla/usuariosDePrueba.js';
import { sembrarDatosDePrueba } from './infra/semilla/datosDePrueba.js';
import { crearHasherBcrypt } from './infra/seguridad/hasherBcrypt.js';
import { crearServicioTokens } from './infra/seguridad/tokensJose.js';
import { crearServicioIdempotencia } from './dominio/idempotencia/servicio.js';
import { crearEjecutorIdempotente } from './infra/http/idempotencia.js';
import { crearRegistrarUsuario } from './dominio/identidad/casos-uso/registrarUsuario.js';
import { crearAutenticar as crearCasoAutenticar } from './dominio/identidad/casos-uso/autenticar.js';
import {
  crearCerrarSesion,
  crearRenovarSesion,
  crearRevocarSesiones,
} from './dominio/identidad/casos-uso/sesiones.js';
import {
  crearAltaDeUsuario,
  crearCambiarEstadoUsuario,
  crearListarUsuariosAdministracion,
  crearObtenerUsuario,
} from './dominio/identidad/casos-uso/usuarios.js';
import {
  crearConfirmarRecuperacion,
  crearSolicitarRecuperacion,
} from './dominio/identidad/casos-uso/recuperacion.js';
import {
  crearOActualizarPerfil,
  crearObtenerEstadoCuenta,
  crearObtenerPerfil,
} from './dominio/clientes/casos-uso/perfil.js';
import {
  crearActualizarDireccion,
  crearDireccion,
  crearEliminarDireccion,
  crearListarDirecciones,
} from './dominio/clientes/casos-uso/direcciones.js';
import {
  crearActualizarPreferencias,
  crearObtenerPreferencias,
} from './dominio/clientes/casos-uso/preferencias.js';
import { crearListarHistorialViajes } from './dominio/clientes/casos-uso/historial.js';
import {
  crearCalificarConductor,
  crearListarCalificaciones,
} from './dominio/clientes/casos-uso/calificaciones.js';
import { crearCasosConductores } from './dominio/conductores/servicio.js';
import { crearCasosUbicacion } from './dominio/ubicacion/servicio.js';
import { crearCasosDespacho } from './dominio/despacho/servicio.js';
import { crearCasosViajes } from './dominio/viajes/servicio.js';
import { crearServicioTarifas } from './dominio/tarifas/servicio.js';

export function crearRepositoriosMemoria({ parametrosTarifa } = {}) {
  // Mismo `Set` para los dos adaptadores: emula el `UNIQUE (orden_id)` de
  // `tarifas.liquidacion_ordenes` y permite que el reintegro vea una orden ya liquidada.
  const ordenesEnLiquidacion = new Set();
  const ordenes = crearRepositorioOrdenesMemoria({ ordenesEnLiquidacion });

  return {
    usuarios: crearRepositorioUsuariosMemoria(),
    sesiones: crearRepositorioSesionesMemoria(),
    recuperacion: crearRepositorioRecuperacionMemoria(),
    idempotencia: crearRepositorioIdempotenciaMemoria(),
    clientes: {
      perfiles: crearRepositorioClientesMemoria(),
      direcciones: crearRepositorioDireccionesMemoria(),
      preferencias: crearRepositorioPreferenciasMemoria(),
      calificaciones: crearRepositorioCalificacionesMemoria(),
    },
    conductores: crearRepositorioConductoresMemoria(),
    ubicacion: crearRepositorioUbicacionesMemoria(),
    despacho: crearRepositorioDespachoMemoria(),
    viajes: crearRepositorioViajesMemoria(),
    tarifas: crearRepositorioTarifasMemoria({ parametrosIniciales: parametrosTarifa }),
    metodosPago: crearRepositorioMetodosPagoMemoria(),
    ordenes,
    liquidaciones: crearRepositorioLiquidacionesMemoria({
      repositorioOrdenes: ordenes,
      ordenesEnLiquidacion,
    }),
  };
}

export function crearRepositoriosPg(pool) {
  return {
    usuarios: crearRepositorioUsuariosPg(pool),
    sesiones: crearRepositorioSesionesPg(pool),
    recuperacion: crearRepositorioRecuperacionPg(pool),
    idempotencia: crearRepositorioIdempotenciaPg(pool),
    clientes: {
      perfiles: crearRepositorioClientesPg(pool),
      direcciones: crearRepositorioDireccionesPg(pool),
      preferencias: crearRepositorioPreferenciasPg(pool),
      calificaciones: crearRepositorioCalificacionesPg(pool),
    },
    conductores: crearRepositorioConductoresPg(pool),
    ubicacion: crearRepositorioUbicacionesPg(pool),
    despacho: crearRepositorioDespachoPg(pool),
    viajes: crearRepositorioViajesPg(pool),
    tarifas: crearRepositorioTarifasPg(pool),
    metodosPago: crearRepositorioMetodosPagoPg(pool),
    ordenes: crearRepositorioOrdenesPg(pool),
    liquidaciones: crearRepositorioLiquidacionesPg(pool),
  };
}

export async function crearAplicacion({
  entorno = cargarEntorno(),
  dependencias = {},
} = {}) {
  let pool = dependencias.pool ?? null;

  if (!dependencias.repositorios && entorno.PERSISTENCIA === 'postgres' && !pool) {
    pool = crearPool(entorno);
  }

  const repositorios =
    dependencias.repositorios ??
    (entorno.PERSISTENCIA === 'postgres'
      ? crearRepositoriosPg(pool)
      : crearRepositoriosMemoria({ parametrosTarifa: parametrosTarifaDesdeEntorno(entorno) }));

  let cerrarUbicacion = null;
  if (entorno.UBICACION_INGESTA === 'lotes') {
    const ubicacionConLotes = crearRepositorioUbicacionesLotes(repositorios.ubicacion, {
      maximo: entorno.UBICACION_LOTE_MAXIMO,
      esperaMs: entorno.UBICACION_LOTE_ESPERA_MS,
    });
    repositorios.ubicacion = ubicacionConLotes.repositorio;
    cerrarUbicacion = ubicacionConLotes.cerrar;
  }

  const hasher = dependencias.hasher ?? crearHasherBcrypt(entorno.BCRYPT_COSTO);
  /**
   * Siembra los usuarios de prueba a través del puerto, de modo que `PERSISTENCIA=memoria`
   * arranque con cuentas usables sin necesitar PostgreSQL ni `npm run seed`. El entorno
   * rechaza esta variable en producción.
   */
  if (entorno.SEMILLA_AL_ARRANCAR) {
    const resultado = await sembrarUsuariosEnRepositorio({
      repositorioUsuarios: repositorios.usuarios,
      hasher,
      reloj: relojSistema,
    });
    logger.info('usuarios de prueba sembrados al arrancar', resultado);
  }

  const servicioTokens =
    dependencias.servicioTokens ??
    crearServicioTokens({
      secreto: entorno.JWT_SECRET,
      emisor: entorno.JWT_EMISOR,
      audiencia: entorno.JWT_AUDIENCIA,
      ttlAccesoSegundos: entorno.JWT_TTL_ACCESO_SEGUNDOS,
    });

  const notificador =
    dependencias.notificador ??
    (entorno.NODE_ENV === 'test' ? crearNotificadorMemoria() : crearNotificadorLog());

  // M1 sigue siendo el dueño de la identidad. Este adaptador expone `obtenerUsuario` para
  // las lecturas puntuales de M2/M3 y `obtenerUsuarios` en lote para la cola administrativa
  // de M3; ambos modos (memoria y PostgreSQL) comparten el mismo puerto.
  const servicioIdentidad =
    dependencias.servicioIdentidad ??
    crearServicioIdentidad({ repositorioUsuarios: repositorios.usuarios });
  /**
   * M2 y M3 dependen de `ServicioViajes` (M6), y M6 depende de M3 para liberar al conductor:
   * hay un ciclo. Se rompe acá, en el cableado, y no en el dominio (ADR 8, decisión 6).
   * El reenviador arranca apuntando al adaptador `no disponible` y, una vez construido M6,
   * se le cambia el destino más abajo. Si el consumidor inyecta su propio `servicioViajes`
   * (los tests de M2 y M3 lo hacen), se respeta y no se reemplaza.
   */
  const servicioViajesExterno = dependencias.servicioViajes ?? null;
  const servicioViajesDiferido = crearServicioViajesDiferido(
    servicioViajesExterno ?? crearServicioViajesNoDisponible(),
  );
  const servicioViajes = servicioViajesDiferido;

  const ttlAccesoMs = entorno.JWT_TTL_ACCESO_SEGUNDOS * 1000;
  const ttlRefrescoMs = entorno.JWT_TTL_REFRESCO_SEGUNDOS * 1000;

  const servicioIdempotencia = crearServicioIdempotencia({
    repositorio: repositorios.idempotencia,
    reloj: relojSistema,
    ttlMs: entorno.IDEMPOTENCIA_TTL_MS,
  });
  const ejecutarIdempotente = crearEjecutorIdempotente({ servicioIdempotencia });

  const casosBase = {
    registrarUsuario: crearRegistrarUsuario({
      repositorioUsuarios: repositorios.usuarios,
      hasher,
      reloj: relojSistema,
    }),
    autenticar: crearCasoAutenticar({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      hasher,
      servicioTokens,
      reloj: relojSistema,
      ttlAccesoMs,
      ttlRefrescoMs,
    }),
    renovarSesion: crearRenovarSesion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      servicioTokens,
      reloj: relojSistema,
      ttlAccesoMs,
      ttlRefrescoMs,
    }),
    cerrarSesion: crearCerrarSesion({
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    revocarSesiones: crearRevocarSesiones({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    obtenerUsuario: crearObtenerUsuario({
      repositorioUsuarios: repositorios.usuarios,
    }),
    cambiarEstadoUsuario: crearCambiarEstadoUsuario({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    listarUsuariosAdministracion: crearListarUsuariosAdministracion({
      repositorioUsuarios: repositorios.usuarios,
    }),
    altaDeUsuario: crearAltaDeUsuario({
      repositorioUsuarios: repositorios.usuarios,
      hasher,
      reloj: relojSistema,
    }),
    solicitarRecuperacion: crearSolicitarRecuperacion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioRecuperacion: repositorios.recuperacion,
      servicioTokens,
      notificador,
      reloj: relojSistema,
      ttlRecuperacionMs: entorno.RECUPERACION_TTL_MS,
    }),
    confirmarRecuperacion: crearConfirmarRecuperacion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioRecuperacion: repositorios.recuperacion,
      repositorioSesiones: repositorios.sesiones,
      hasher,
      servicioTokens,
      reloj: relojSistema,
    }),
  };
  const casos = instrumentarCasos('identidad', casosBase);

  const casosClientesBase = {
    crearOActualizarPerfil: crearOActualizarPerfil({
      repositorioClientes: repositorios.clientes.perfiles,
      servicioIdentidad,
      reloj: relojSistema,
    }),
    obtenerPerfil: crearObtenerPerfil({
      repositorioClientes: repositorios.clientes.perfiles,
      servicioIdentidad,
    }),
    obtenerEstadoCuenta: crearObtenerEstadoCuenta({
      repositorioClientes: repositorios.clientes.perfiles,
      servicioIdentidad,
    }),
    listarDirecciones: crearListarDirecciones({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioDirecciones: repositorios.clientes.direcciones,
    }),
    crearDireccion: crearDireccion({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioDirecciones: repositorios.clientes.direcciones,
      reloj: relojSistema,
    }),
    actualizarDireccion: crearActualizarDireccion({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioDirecciones: repositorios.clientes.direcciones,
      reloj: relojSistema,
    }),
    eliminarDireccion: crearEliminarDireccion({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioDirecciones: repositorios.clientes.direcciones,
    }),
    obtenerPreferencias: crearObtenerPreferencias({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioPreferencias: repositorios.clientes.preferencias,
    }),
    actualizarPreferencias: crearActualizarPreferencias({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioPreferencias: repositorios.clientes.preferencias,
      reloj: relojSistema,
    }),
    listarHistorialViajes: crearListarHistorialViajes({ servicioViajes }),
    calificarConductor: crearCalificarConductor({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioCalificaciones: repositorios.clientes.calificaciones,
      servicioViajes,
      reloj: relojSistema,
    }),
    listarCalificaciones: crearListarCalificaciones({
      repositorioClientes: repositorios.clientes.perfiles,
      repositorioCalificaciones: repositorios.clientes.calificaciones,
    }),
  };
  const casosClientes = instrumentarCasos('clientes', casosClientesBase);

  const casosConductores = instrumentarCasos('conductores', crearCasosConductores({
    repositorio: repositorios.conductores,
    servicioIdentidad,
    servicioViajes,
    reloj: relojSistema,
  }));

  const servicioMapas =
    dependencias.servicioMapas ??
    (entorno.MAPAS_ADAPTADOR === 'falso'
      ? crearServicioMapasFalso()
      : crearServicioMapasHaversine({ velocidadPromedioKmh: entorno.ETA_VELOCIDAD_PROMEDIO_KMH }));

  const configuracionUbicacion = Object.freeze({
    ttlMs: entorno.UBICACION_TTL_MS,
    radioBusquedaM: entorno.UBICACION_RADIO_BUSQUEDA_M,
    retencionDias: entorno.UBICACION_RETENCION_DIAS,
    geohashPrecision: entorno.GEOHASH_PRECISION,
  });

  const casosUbicacion = instrumentarCasos('ubicacion', crearCasosUbicacion({
    repositorio: repositorios.ubicacion,
    servicioConductores: casosConductores,
    servicioMapas,
    // Seguimiento en vivo: M4 avisa cada posición por el mismo puerto diferido que ya rompe
    // el ciclo con M6. Acá todavía apunta al adaptador «no disponible», que no publica nada;
    // el destino real se establece abajo, cuando M6 ya existe.
    servicioViajes,
    reloj: relojSistema,
    configuracion: configuracionUbicacion,
  }));

  const casosDespacho = instrumentarCasos('despacho', crearCasosDespacho({
    repositorio: repositorios.despacho,
    servicioConductores: casosConductores,
    servicioUbicacion: casosUbicacion,
    servicioMapas,
    reloj: relojSistema,
    configuracion: Object.freeze({
      ofertaTtlMs: entorno.DESPACHO_OFERTA_TTL_MS,
      busquedaMs: entorno.DESPACHO_BUSQUEDA_MS,
      ofertasSimultaneas: entorno.DESPACHO_OFERTAS_SIMULTANEAS,
      radioBusquedaM: entorno.DESPACHO_RADIO_BUSQUEDA_M ?? entorno.UBICACION_RADIO_BUSQUEDA_M,
    }),
  }));

  const busEventosViajes = dependencias.busEventosViajes ?? crearBusEventosMemoria({ logger });

  /**
   * M7 — Tarifas, cortes 1a, 1b, 2, 3a, 4a, 4b y 5a. Se construye antes que M6 porque M6
   * consume el puerto `ServicioTarifas` para el cargo de cancelación, el precio compartido y
   * el registro de la tarifa final. Usa el puerto `ServicioMapas` directamente; así M7 no
   * depende del servicio de ubicación de M4. Los medios de pago, la pasarela y las
   * liquidaciones son simulados: no hay red, no se recibe un PAN y las referencias son
   * deterministas por orden o por liquidación.
   */
  const pasarelaPagos = dependencias.pasarelaPagos ?? crearPasarelaPagosSimulada();
  const casosTarifas = instrumentarCasos('tarifas', crearServicioTarifas({
    repositorio: repositorios.tarifas,
    repositorioMetodosPago: repositorios.metodosPago,
    repositorioOrdenes: repositorios.ordenes,
    repositorioLiquidaciones: repositorios.liquidaciones,
    tokenizador: crearTokenizadorSimulado(),
    pasarelaPagos,
    servicioMapas,
    reloj: relojSistema,
    cotizacionTtlMs: entorno.TARIFAS_COTIZACION_TTL_MS,
  }));
  // La inyección sigue disponible para pruebas que reemplazan el puerto completo.
  const servicioTarifas = dependencias.servicioTarifas ?? casosTarifas;

  const casosViajes = instrumentarCasos('viajes', crearCasosViajes({
    repositorio: repositorios.viajes,
    servicioDespacho: casosDespacho,
    servicioConductores: casosConductores,
    servicioTarifas,
    servicioMapas,
    // M6 → M4 no necesita diferirse: `casosUbicacion` ya está construido en este punto.
    servicioUbicacion: casosUbicacion,
    busEventos: busEventosViajes,
    reloj: relojSistema,
    configuracion: Object.freeze({
      graciaCancelacionMs: entorno.VIAJES_GRACIA_CANCELACION_MS,
      intentosCodigoMaximos: entorno.VIAJES_INTENTOS_CODIGO_MAXIMOS,
      compartidoDesvioMaximoM: entorno.VIAJES_COMPARTIDO_DESVIO_MAXIMO_M,
      compartidoDemoraMaximaS: entorno.VIAJES_COMPARTIDO_DEMORA_MAXIMA_S,
    }),
    logger,
  }), {
    // M7 ya registra la tarifa final y captura contra la pasarela simulada, pero M6 la trata
    // como best-effort: una caída de M7 no revierte el viaje. El indicador de métricas queda
    // en false porque el importe proviene de parámetros persistidos, no de un valor inventado.
    tarifasSimuladas: false,
  });

  // Cierre del ciclo: desde acá, el historial y las calificaciones de M2 y M3 dejan de
  // responder 503 y pasan a leer los viajes reales de M6.
  if (!servicioViajesExterno) {
    servicioViajesDiferido.establecerDestino(
      crearServicioViajes({
        repositorio: repositorios.viajes,
        busEventos: busEventosViajes,
        logger,
      }),
    );
  }

  const vencimientosDespacho = crearVencimientosDespacho({
    casos: casosDespacho,
    intervaloMs: entorno.DESPACHO_VENCIMIENTOS_INTERVALO_MS,
    logger,
  });

  const limpiezaUbicacion = crearLimpiezaUbicacion({
    repositorio: repositorios.ubicacion,
    reloj: relojSistema,
    configuracion: configuracionUbicacion,
    logger,
  });

  const autenticar = crearAutenticar({
    servicioTokens,
    repositorioSesiones: repositorios.sesiones,
    repositorioUsuarios: repositorios.usuarios,
    reloj: relojSistema,
  });

  const limitadorLogin = crearLimitadorTasa({
    maximo: entorno.RATE_LIMIT_LOGIN_MAX,
    ventanaMs: entorno.RATE_LIMIT_LOGIN_VENTANA_MS,
  });

  const verificarListo = async () => {
    if (!pool) {
      return true;
    }
    const { rows } = await pool.query(
      "SELECT to_regclass('identidad.usuarios') AS identidad, to_regclass('clientes.perfiles') AS clientes, to_regclass('conductores.perfiles') AS conductores, to_regclass('ubicacion.posiciones_vigentes') AS ubicacion, to_regclass('despacho.solicitudes') AS despacho, to_regclass('viajes.viajes') AS viajes, to_regclass('viajes.pasajeros') AS pasajeros, to_regclass('tarifas.parametros') AS tarifas_parametros, to_regclass('tarifas.cotizaciones') AS tarifas_cotizaciones, to_regclass('tarifas.metodos_pago') AS tarifas_metodos_pago, to_regclass('tarifas.ordenes') AS tarifas_ordenes, to_regclass('tarifas.operaciones') AS tarifas_operaciones, to_regclass('tarifas.liquidaciones') AS tarifas_liquidaciones, to_regclass('tarifas.liquidacion_ordenes') AS tarifas_liquidacion_ordenes",
    );
    return Boolean(rows[0]?.identidad && rows[0]?.clientes && rows[0]?.conductores &&
      rows[0]?.ubicacion && rows[0]?.despacho && rows[0]?.viajes && rows[0]?.pasajeros &&
      rows[0]?.tarifas_parametros && rows[0]?.tarifas_cotizaciones &&
      rows[0]?.tarifas_metodos_pago && rows[0]?.tarifas_ordenes &&
      rows[0]?.tarifas_operaciones && rows[0]?.tarifas_liquidaciones &&
      rows[0]?.tarifas_liquidacion_ordenes);
  };

  const app = crearApp({
    entorno,
    casos,
    casosClientes,
    casosConductores,
    casosUbicacion,
    casosDespacho,
    casosViajes,
    casosTarifas,
    autenticar,
    limitadorLogin,
    ejecutarIdempotente,
    verificarListo,
  });

  /**
   * Segunda etapa de la siembra, la que necesita los casos de uso ya construidos: perfiles,
   * vehículo, documentación, habilitación, disponibilidad y método de pago. Va acá y no junto
   * a la siembra de cuentas porque arriba todavía no existe ningún caso de uso.
   */
  if (entorno.SEMILLA_AL_ARRANCAR) {
    const datos = await sembrarDatosDePrueba({
      casosConductores,
      casosClientes,
      casosTarifas,
      casosUbicacion,
      repositorioUsuarios: repositorios.usuarios,
      reloj: relojSistema,
      registrar: (mensaje) => logger.warn(mensaje),
    });
    logger.info('datos de prueba sembrados al arrancar', datos);
  }

  return {
    app,
    casos,
    casosClientes,
    casosConductores,
    casosUbicacion,
    casosDespacho,
    casosViajes,
    casosTarifas,
    repositorios,
    notificador,
    servicioTokens,
    servicioIdentidad,
    servicioViajes,
    servicioMapas,
    servicioTarifas,
    pasarelaPagos,
    busEventosViajes,
    hasher,
    verificarListo,
    limpiezaUbicacion,
    vencimientosDespacho,
    cerrar: async () => {
      limpiezaUbicacion.detener();
      vencimientosDespacho.detener();
      if (cerrarUbicacion) {
        await cerrarUbicacion();
      }
      if (pool && !dependencias.pool) {
        await pool.end();
      }
    },
  };
}
