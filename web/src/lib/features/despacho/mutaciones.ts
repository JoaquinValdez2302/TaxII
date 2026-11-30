import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import {
  cancelarSolicitud,
  crearSolicitudViaje,
  estimarRecorrido,
  responderOferta
} from './api.js';
import { CLAVE_VIAJE_ACTIVO } from '$lib/features/viajes/queries.js';
import { CLAVE_OFERTAS_CONDUCTOR, CLAVE_SOLICITUD, CLAVE_SOLICITUDES } from './queries.js';
import type {
  DatosCancelacionSolicitud,
  DatosEstimacion,
  DatosSolicitud,
  DecisionOferta
} from './tipos.js';

interface VariablesSolicitud {
  datos: DatosSolicitud;
  claveIdempotencia: string;
}

interface VariablesCancelacion {
  solicitudId: string;
  datos: DatosCancelacionSolicitud;
  claveIdempotencia: string;
}

interface VariablesRespuestaOferta {
  ofertaId: string;
  decision: DecisionOferta;
  claveIdempotencia: string;
}

export function usarMutacionEstimarRecorrido() {
  return createMutation(() => ({
    mutationFn: (datos: DatosEstimacion) => estimarRecorrido(datos)
  }));
}

export function usarMutacionCrearSolicitud() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesSolicitud) =>
      crearSolicitudViaje(datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_SOLICITUD(respuesta.solicitud.id), respuesta.solicitud);
      void cliente.invalidateQueries({ queryKey: CLAVE_SOLICITUDES });
    }
  }));
}

export function usarMutacionResponderOferta() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ ofertaId, decision, claveIdempotencia }: VariablesRespuestaOferta) =>
      responderOferta(ofertaId, decision, claveIdempotencia),
    onSuccess: (_resultado, variables) => {
      void cliente.invalidateQueries({ queryKey: CLAVE_OFERTAS_CONDUCTOR });
      // Aceptar una oferta crea el viaje, que es otra consulta. Sin invalidarla, el chofer
      // que ya estaba mirando «Viaje activo» seguía viendo que no tenía ninguno.
      if (variables.decision === 'aceptada') {
        void cliente.invalidateQueries({ queryKey: CLAVE_VIAJE_ACTIVO });
      }
    }
  }));
}

export function usarMutacionCancelarSolicitud() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ solicitudId, datos, claveIdempotencia }: VariablesCancelacion) =>
      cancelarSolicitud(solicitudId, datos, claveIdempotencia),
    onSuccess: (solicitud) => {
      cliente.setQueryData(CLAVE_SOLICITUD(solicitud.id), solicitud);
      void cliente.invalidateQueries({ queryKey: CLAVE_SOLICITUDES });
    }
  }));
}
