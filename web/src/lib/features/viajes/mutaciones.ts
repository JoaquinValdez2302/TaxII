import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { CLAVE_HISTORIAL_VIAJES } from '$lib/features/clientes/queries.js';
import { CLAVE_OPERADOR } from '$lib/features/operador/queries.js';
import { CLAVE_ORDENES_VIAJE } from '$lib/features/tarifas/queries.js';
import {
  cancelarViajeCliente,
  cancelarViajeConductor,
  cancelarViajeOperador,
  cotizarIncorporacion,
  crearViaje,
  declararArribo,
  emitirCodigoVerificacion,
  finalizarViaje,
  incorporarPasajero,
  iniciarViaje
} from './api.js';
import { CLAVE_PASAJEROS_VIAJE, CLAVE_VIAJE, CLAVE_VIAJE_ACTIVO } from './queries.js';
import type {
  DatosCancelacionViaje,
  DatosFinalizacionViaje,
  DatosInicioViaje,
  IncorporacionEntrada
} from './tipos.js';

interface VariablesCodigo {
  viajeId: string;
  claveIdempotencia: string;
}

interface VariablesArribo {
  viajeId: string;
  claveIdempotencia: string;
}

interface VariablesInicio {
  viajeId: string;
  datos: DatosInicioViaje;
  claveIdempotencia: string;
}

interface VariablesFinalizacion {
  viajeId: string;
  datos: DatosFinalizacionViaje;
  claveIdempotencia: string;
}

interface VariablesCancelacion {
  viajeId: string;
  datos: DatosCancelacionViaje;
  claveIdempotencia: string;
}

interface VariablesCrearViaje {
  solicitudId: string;
  claveIdempotencia: string;
}

interface VariablesCotizacionIncorporacion {
  viajeId: string;
  datos: IncorporacionEntrada;
}

interface VariablesIncorporacion {
  viajeId: string;
  datos: IncorporacionEntrada;
  claveIdempotencia: string;
}

export function usarMutacionCrearViaje() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ solicitudId, claveIdempotencia }: VariablesCrearViaje) =>
      crearViaje(solicitudId, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, respuesta.viaje);
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
    }
  }));
}

/** Cotizar no crea recursos ni exige `Idempotency-Key`. */
export function usarMutacionCotizarIncorporacion() {
  return createMutation(() => ({
    mutationFn: ({ viajeId, datos }: VariablesCotizacionIncorporacion) =>
      cotizarIncorporacion(viajeId, datos)
  }));
}

/**
 * La incorporación crea un pasajero y registra su precio: invalida participantes, viaje,
 * activo, órdenes del viaje e historial para que el resto de la aplicación vea el cambio.
 */
export function usarMutacionIncorporarPasajero() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesIncorporacion) =>
      incorporarPasajero(viajeId, datos, claveIdempotencia),
    onSuccess: (_pasajero, variables) => {
      void cliente.invalidateQueries({ queryKey: CLAVE_PASAJEROS_VIAJE(variables.viajeId) });
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE(variables.viajeId) });
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
      void cliente.invalidateQueries({ queryKey: CLAVE_ORDENES_VIAJE(variables.viajeId) });
      void cliente.invalidateQueries({ queryKey: CLAVE_HISTORIAL_VIAJES });
    }
  }));
}

export function usarMutacionEmitirCodigoVerificacion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, claveIdempotencia }: VariablesCodigo) =>
      emitirCodigoVerificacion(viajeId, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, respuesta.viaje);
    }
  }));
}

export function usarMutacionCancelarViajeCliente() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesCancelacion) =>
      cancelarViajeCliente(viajeId, datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, null);
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
      void cliente.invalidateQueries({ queryKey: CLAVE_HISTORIAL_VIAJES });
    }
  }));
}

export function usarMutacionArribo() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, claveIdempotencia }: VariablesArribo) =>
      declararArribo(viajeId, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, respuesta.viaje);
    }
  }));
}

export function usarMutacionIniciarViaje() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesInicio) =>
      iniciarViaje(viajeId, datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, respuesta.viaje);
    }
  }));
}

export function usarMutacionFinalizarViaje() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesFinalizacion) =>
      finalizarViaje(viajeId, datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, null);
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
    }
  }));
}

export function usarMutacionCancelarViajeConductor() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesCancelacion) =>
      cancelarViajeConductor(viajeId, datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, null);
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
    }
  }));
}

/**
 * Cancelación asistida por operación. Además del detalle, invalida la cola del panel operativo:
 * un viaje cancelado deja de pertenecer a `activo` y pasa al filtro `cancelado`.
 */
export function usarMutacionCancelarViajeOperador() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ viajeId, datos, claveIdempotencia }: VariablesCancelacion) =>
      cancelarViajeOperador(viajeId, datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_VIAJE(respuesta.viaje.id), respuesta.viaje);
      cliente.setQueryData(CLAVE_VIAJE_ACTIVO, null);
      void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
      void cliente.invalidateQueries({ queryKey: CLAVE_OPERADOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_HISTORIAL_VIAJES });
    }
  }));
}
