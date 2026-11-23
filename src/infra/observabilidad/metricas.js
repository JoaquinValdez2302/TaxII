import { performance } from 'node:perf_hooks';
import { metrics } from '@opentelemetry/api';

let instrumentos = null;
let anteriorCpuGauge = null;

function muestrearCpu() {
  const uso = process.cpuUsage();
  const instante = performance.now();
  const anterior = anteriorCpuGauge;
  anteriorCpuGauge = { uso, instante };

  if (!anterior) {
    return 0;
  }

  const micros = uso.user - anterior.uso.user + uso.system - anterior.uso.system;
  const intervaloMs = instante - anterior.instante;
  return intervaloMs > 0 ? Math.max(0, (micros / 1000 / intervaloMs) * 100) : 0;
}

function obtenerInstrumentos() {
  if (instrumentos) {
    return instrumentos;
  }

  const meter = metrics.getMeter('taxii', '0.1.0');
  instrumentos = {
    ofertas: meter.createCounter('taxii.dispatch.offers', {
      description: 'Ofertas de despacho emitidas, aceptadas, rechazadas o vencidas.',
      unit: '{oferta}',
    }),
    busquedas: meter.createCounter('taxii.dispatch.searches', {
      description: 'Búsquedas de despacho creadas, agotadas o reabiertas.',
      unit: '{busqueda}',
    }),
    tiempoAsignacion: meter.createHistogram('taxii.dispatch.time_to_assignment', {
      description: 'Tiempo entre la creación de la solicitud y su asignación.',
      unit: 's',
    }),
    transiciones: meter.createCounter('taxii.trips.transitions', {
      description: 'Transiciones de estado de viajes.',
      unit: '{transicion}',
    }),
    cancelaciones: meter.createCounter('taxii.trips.cancellations', {
      description: 'Cancelaciones de viajes por origen y aplicación de cargo.',
      unit: '{cancelacion}',
    }),
    cargoCancelacion: meter.createHistogram('taxii.trips.cancellation_charge', {
      description: 'Importe de cargos de cancelación calculados por tarifas simuladas.',
      unit: '{monto}',
    }),
    lagUbicacion: meter.createHistogram('taxii.location.update_lag', {
      description: 'Demora entre el registro y la recepción de una posición.',
      unit: 's',
    }),
    busquedasCercanos: meter.createCounter('taxii.location.nearby_searches', {
      description: 'Búsquedas de conductores cercanos.',
      unit: '{busqueda}',
    }),
    idempotencia: meter.createCounter('taxii.idempotency.executions', {
      description: 'Ejecuciones de operaciones idempotentes.',
      unit: '{ejecucion}',
    }),
    login: meter.createCounter('taxii.auth.login_attempts', {
      description: 'Intentos de inicio de sesión.',
      unit: '{intento}',
    }),
    rateLimit: meter.createCounter('taxii.auth.rate_limited', {
      description: 'Peticiones rechazadas por el limitador de tasa.',
      unit: '{peticion}',
    }),
    sseConexiones: meter.createUpDownCounter('taxii.sse.connections', {
      description: 'Conexiones SSE activas.',
      unit: '{conexion}',
    }),
    sseEventos: meter.createCounter('taxii.sse.events', {
      description: 'Eventos SSE enviados a los clientes.',
      unit: '{evento}',
    }),
    jobsRuns: meter.createCounter('taxii.jobs.runs', {
      description: 'Ejecuciones de tareas periódicas.',
      unit: '{ejecucion}',
    }),
    jobsDuration: meter.createHistogram('taxii.jobs.duration', {
      description: 'Duración de tareas periódicas.',
      unit: 's',
    }),
    cpu: meter.createObservableGauge('taxii.process.cpu', {
      description: 'Porcentaje de CPU del proceso entre recolecciones.',
      unit: '%',
    }),
  };

  instrumentos.cpu.addCallback((resultado) => {
    resultado.observe(muestrearCpu());
  });

  return instrumentos;
}

export function registrarMetricasProceso() {
  obtenerInstrumentos();
}

function atributos(valores) {
  return Object.fromEntries(
    Object.entries(valores).filter(([, valor]) => valor !== undefined && valor !== null),
  );
}

function segundos(valor) {
  return Number.isFinite(valor) && valor >= 0 ? valor : 0;
}

export function registrarOferta(resultado, cantidad = 1) {
  if (cantidad > 0) {
    obtenerInstrumentos().ofertas.add(cantidad, atributos({ resultado }));
  }
}

export function registrarBusqueda(resultado, cantidad = 1) {
  if (cantidad > 0) {
    obtenerInstrumentos().busquedas.add(cantidad, atributos({ resultado }));
  }
}

export function registrarTiempoAsignacion(segundosTranscurridos) {
  obtenerInstrumentos().tiempoAsignacion.record(segundos(segundosTranscurridos));
}

export function registrarTransicion({ operacion, hacia }) {
  obtenerInstrumentos().transiciones.add(1, atributos({ operacion, hacia }));
}

export function registrarCancelacion({ origen, conCargo, tarifasSimuladas }) {
  obtenerInstrumentos().cancelaciones.add(1, atributos({
    origen,
    con_cargo: conCargo ? 'true' : 'false',
    tarifas_simuladas: tarifasSimuladas ? 'true' : 'false',
  }));
}

export function registrarCargoCancelacion({ importe, moneda, simulado }) {
  if (!Number.isFinite(importe)) {
    return;
  }
  obtenerInstrumentos().cargoCancelacion.record(importe, atributos({
    moneda,
    tarifas_simuladas: simulado ? 'true' : 'false',
  }));
}

export function registrarLagUbicacion(segundosTranscurridos) {
  obtenerInstrumentos().lagUbicacion.record(segundos(segundosTranscurridos));
}

export function registrarBusquedaCercanos(resultado) {
  obtenerInstrumentos().busquedasCercanos.add(1, atributos({ resultado }));
}

export function registrarIdempotencia(resultado) {
  obtenerInstrumentos().idempotencia.add(1, atributos({ resultado }));
}

export function registrarLogin(resultado) {
  obtenerInstrumentos().login.add(1, atributos({ resultado }));
}

export function registrarRateLimit(endpoint) {
  obtenerInstrumentos().rateLimit.add(1, atributos({ endpoint }));
}

export function registrarSseConexion(delta) {
  obtenerInstrumentos().sseConexiones.add(delta);
}

export function registrarSseEvento(tipo) {
  obtenerInstrumentos().sseEventos.add(1, atributos({ tipo }));
}

export function registrarJob({ nombre, duracionSegundos, resultado }) {
  const inst = obtenerInstrumentos();
  inst.jobsRuns.add(1, atributos({ job: nombre, resultado }));
  inst.jobsDuration.record(segundos(duracionSegundos), atributos({ job: nombre }));
}
