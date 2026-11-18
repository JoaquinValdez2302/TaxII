import { context, trace } from '@opentelemetry/api';
import { telemetriaHabilitada } from './cicloTelemetria.js';
import { marcarErrorEnSpan } from './spanErrores.js';
import {
  registrarBusqueda,
  registrarBusquedaCercanos,
  registrarCargoCancelacion,
  registrarCancelacion,
  registrarLagUbicacion,
  registrarLogin,
  registrarOferta,
  registrarTiempoAsignacion,
  registrarTransicion,
} from './metricas.js';

const MARCA = Symbol.for('taxii.otel.casos.instrumentados');
const TARGET_STATE = Object.freeze({
  crearViaje: 'asignado',
  declararArribo: 'arribado',
  iniciarViaje: 'en_curso',
  finalizarViaje: 'finalizado',
});

function segundosEntre(desde, hasta) {
  const inicio = new Date(desde).getTime();
  const fin = new Date(hasta).getTime();
  if (!Number.isFinite(inicio) || !Number.isFinite(fin)) {
    return undefined;
  }
  return Math.max(0, (fin - inicio) / 1000);
}

function registrarResultadoDeNegocio(modulo, operacion, resultado, configuracion) {
  if (resultado?.reutilizada || resultado?.reutilizado) {
    return;
  }

  if (modulo === 'identidad' && operacion === 'autenticar') {
    registrarLogin('exitoso');
  }

  if (modulo === 'ubicacion') {
    if (operacion === 'registrarPosicion') {
      const posicion = resultado?.posicion;
      registrarLagUbicacion(segundosEntre(posicion?.registradaEn, posicion?.recibidaEn));
    }
    if (operacion === 'buscarCercanos') {
      registrarBusquedaCercanos('ok');
    }
  }

  if (modulo === 'despacho') {
    if (operacion === 'crearSolicitud' || operacion === 'crearSolicitudDesdeReserva') {
      registrarBusqueda('creada');
      registrarOferta('emitida', resultado?.ofertasEmitidas ?? 0);
    }
    if (operacion === 'responderOferta') {
      const estado = resultado?.oferta?.estado;
      if (estado === 'aceptada' || estado === 'rechazada') {
        registrarOferta(estado, 1);
      }
      const solicitud = resultado?.solicitud;
      if (estado === 'aceptada' && solicitud?.asignadaEn) {
        registrarTiempoAsignacion(segundosEntre(solicitud.creadoEn, solicitud.asignadaEn));
      }
    }
    if (operacion === 'procesarVencimientos') {
      registrarOferta('vencida', resultado?.ofertasVencidas ?? 0);
      registrarBusqueda('agotada', resultado?.busquedasCerradas ?? 0);
      registrarBusqueda('reofertada', resultado?.solicitudesReofertadas ?? 0);
    }
    if (operacion === 'reintentarBusqueda' || operacion === 'reabrirSolicitud') {
      registrarOferta('emitida', resultado?.ofertasEmitidas ?? 0);
    }
  }

  if (modulo === 'viajes') {
    if (TARGET_STATE[operacion]) {
      registrarTransicion({ operacion, hacia: TARGET_STATE[operacion] });
    }
    if (operacion.startsWith('cancelarPor')) {
      const viaje = resultado?.viaje;
      const origen = operacion.replace('cancelarPor', '').toLowerCase();
      const cargo = viaje?.cargoCancelacion;
      registrarCancelacion({
        origen,
        conCargo: Boolean(cargo?.aplica),
        tarifasSimuladas: configuracion.tarifasSimuladas,
      });
      if (cargo?.aplica) {
        registrarCargoCancelacion({
          importe: cargo.importe,
          moneda: cargo.moneda,
          simulado: configuracion.tarifasSimuladas,
        });
      }
    }
  }
}

export function instrumentarCasos(nombreModulo, casos, configuracion = {}) {
  if (!telemetriaHabilitada() || !casos || casos[MARCA]) {
    return casos;
  }

  const tracer = trace.getTracer('taxii');
  const instrumentados = {};

  for (const [nombre, valor] of Object.entries(casos)) {
    if (typeof valor !== 'function') {
      instrumentados[nombre] = valor;
      continue;
    }

    const operacion = nombre;
    instrumentados[nombre] = async function casoInstrumentado(...args) {
      const span = tracer.startSpan(`taxii.${nombreModulo}.${operacion}`, {
        attributes: {
          'taxii.module': nombreModulo,
          'taxii.operation': operacion,
        },
      });

      const entrada = args[0];
      if (entrada?.actor?.rol) {
        span.setAttribute('taxii.actor.rol', entrada.actor.rol);
      }

      try {
        const resultado = await context.with(
          trace.setSpan(context.active(), span),
          () => valor.apply(this, args),
        );

        span.setAttribute(
          'taxii.result',
          resultado?.reutilizada || resultado?.reutilizado ? 'reutilizado' : 'ok',
        );
        registrarResultadoDeNegocio(nombreModulo, operacion, resultado, configuracion);
        return resultado;
      } catch (error) {
        marcarErrorEnSpan(span, error);
        if (nombreModulo === 'identidad' && operacion === 'autenticar') {
          registrarLogin('fallido');
        }
        if (nombreModulo === 'ubicacion' && operacion === 'buscarCercanos') {
          registrarBusquedaCercanos('error');
        }
        throw error;
      } finally {
        span.end();
      }
    };
  }

  Object.defineProperty(instrumentados, MARCA, {
    value: true,
    enumerable: false,
  });

  return instrumentados;
}
