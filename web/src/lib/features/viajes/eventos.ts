import type { EventoSse } from '$lib/api/sse.js';
import type { Posicion } from '$lib/features/ubicacion/tipos.js';
import type { CargoCancelacion, EstadoViaje, RecorridoViaje, Viaje } from './tipos.js';

export interface EntradaTimelineViaje {
  secuencia: number;
  tipo: string;
  estadoAnterior: EstadoViaje | null;
  estadoNuevo: EstadoViaje;
  motivo: string | null;
  creadoEn: string;
  datos: Record<string, unknown>;
}

const ESTADOS: readonly EstadoViaje[] = [
  'asignado',
  'arribado',
  'en_curso',
  'finalizado',
  'cancelado'
];

export const ETIQUETAS_ESTADO_VIAJE: Record<EstadoViaje, string> = {
  asignado: 'Asignado',
  arribado: 'Conductor arribado',
  en_curso: 'En curso',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado'
};

export const ETIQUETAS_EVENTO_VIAJE: Record<string, string> = {
  viaje_creado: 'Viaje creado',
  conductor_arribo: 'Conductor arribó',
  codigo_emitido: 'Código emitido',
  intento_fallido: 'Intento de inicio fallido',
  viaje_iniciado: 'Viaje iniciado',
  viaje_finalizado: 'Viaje finalizado',
  viaje_cancelado: 'Viaje cancelado',
  pasajero_incorporado: 'Pasajero incorporado'
};

export function esEstadoViaje(valor: unknown): valor is EstadoViaje {
  return typeof valor === 'string' && (ESTADOS as readonly string[]).includes(valor);
}

export function esEstadoTerminal(estado: EstadoViaje): boolean {
  return estado === 'finalizado' || estado === 'cancelado';
}

export function esViaje(valor: unknown): valor is Viaje {
  if (!esObjeto(valor)) {
    return false;
  }
  return (
    typeof valor.id === 'string' &&
    esEstadoViaje(valor.estado) &&
    esObjeto(valor.origen) &&
    esObjeto(valor.destino) &&
    esObjeto(valor.estimacion)
  );
}

/**
 * Posición del conductor que viaja en el flujo del viaje (ADR 8, decisión 5).
 *
 * Los eventos `conductor_posicion` no llevan `id` y no se reproducen al reconectar: no son
 * transiciones y una posición vieja no sirve. El cliente que reconecta recupera la vigente del
 * `snapshot`, por `posicionConductorDeSnapshot`. Por eso hay dos lecturas y no una.
 */
export function esPosicionConductor(valor: unknown): valor is Posicion {
  return (
    esObjeto(valor) &&
    typeof valor.latitud === 'number' &&
    typeof valor.longitud === 'number' &&
    typeof valor.registradaEn === 'string'
  );
}

/** Lee la posición de un evento `conductor_posicion` del flujo vivo. */
export function parsearPosicionConductor(evento: EventoSse<unknown>): Posicion | null {
  if (evento.evento !== 'conductor_posicion' || !esObjeto(evento.datos)) {
    return null;
  }
  return esPosicionConductor(evento.datos.posicion) ? evento.datos.posicion : null;
}

/**
 * Lee la posición del `snapshot`. Es el único punto de recuperación tras una reconexión, así
 * que un snapshot sin posición significa «no hay ninguna vigente» —o el viaje ya está
 * cerrado— y debe borrar la que el cliente tuviera en pantalla, no conservarla.
 */
export function posicionConductorDeSnapshot(datos: unknown): Posicion | null {
  if (!esObjeto(datos)) {
    return null;
  }
  return esPosicionConductor(datos.posicionConductor) ? datos.posicionConductor : null;
}

export function parsearTransicionViaje(evento: EventoSse<unknown>): EntradaTimelineViaje | null {
  if (evento.evento === 'snapshot' || !esObjeto(evento.datos)) {
    return null;
  }

  const datos = evento.datos;
  const tipo = typeof datos.tipo === 'string' ? datos.tipo : evento.evento;
  const secuencia =
    typeof datos.secuencia === 'number'
      ? datos.secuencia
      : evento.id !== undefined
        ? Number.parseInt(evento.id, 10)
        : Number.NaN;
  const estadoNuevo = datos.estadoNuevo;
  const creadoEn = datos.creadoEn;

  if (!Number.isInteger(secuencia) || !esEstadoViaje(estadoNuevo) || typeof creadoEn !== 'string') {
    return null;
  }

  const estadoAnterior = esEstadoViaje(datos.estadoAnterior) ? datos.estadoAnterior : null;
  const motivo = typeof datos.motivo === 'string' ? datos.motivo : null;

  return {
    secuencia,
    tipo,
    estadoAnterior,
    estadoNuevo,
    motivo,
    creadoEn,
    datos
  };
}

export function aplicarTransicionAlViaje(viaje: Viaje, entrada: EntradaTimelineViaje): Viaje {
  const base: Viaje = {
    ...viaje,
    estado: entrada.estadoNuevo,
    actualizadoEn: entrada.creadoEn
  };

  switch (entrada.tipo) {
    case 'conductor_arribo':
      return { ...base, arribadoEn: viaje.arribadoEn ?? entrada.creadoEn };
    case 'codigo_emitido':
      return { ...base, codigoEmitido: true, inicioBloqueado: false };
    case 'intento_fallido': {
      const bloqueado = entrada.datos.bloqueado;
      return typeof bloqueado === 'boolean' ? { ...base, inicioBloqueado: bloqueado } : base;
    }
    case 'viaje_iniciado':
      return {
        ...base,
        iniciadoEn: viaje.iniciadoEn ?? entrada.creadoEn,
        codigoEmitido: true,
        inicioBloqueado: false
      };
    case 'viaje_finalizado': {
      const recorrido = esRecorrido(entrada.datos.recorrido)
        ? entrada.datos.recorrido
        : viaje.recorrido;
      return { ...base, finalizadoEn: entrada.creadoEn, recorrido };
    }
    case 'viaje_cancelado': {
      const canceladoPor = esCanceladoPor(entrada.datos.canceladoPor)
        ? entrada.datos.canceladoPor
        : viaje.canceladoPor;
      const cargoCancelacion = esCargoCancelacion(entrada.datos.cargoCancelacion)
        ? entrada.datos.cargoCancelacion
        : viaje.cargoCancelacion;
      return {
        ...base,
        canceladoEn: entrada.creadoEn,
        canceladoPor,
        motivoCancelacion: entrada.motivo ?? viaje.motivoCancelacion,
        cargoCancelacion
      };
    }
    default:
      return base;
  }
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null;
}

function esRecorrido(valor: unknown): valor is RecorridoViaje {
  return (
    esObjeto(valor) &&
    typeof valor.distanciaMetros === 'number' &&
    typeof valor.duracionSegundos === 'number'
  );
}

function esCanceladoPor(valor: unknown): valor is 'cliente' | 'conductor' | 'operador' {
  return valor === 'cliente' || valor === 'conductor' || valor === 'operador';
}

function esCargoCancelacion(valor: unknown): valor is CargoCancelacion {
  return (
    esObjeto(valor) &&
    typeof valor.aplica === 'boolean' &&
    typeof valor.motivo === 'string' &&
    typeof valor.importe === 'number'
  );
}
