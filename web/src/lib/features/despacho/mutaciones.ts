import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { cancelarSolicitud, crearSolicitudViaje, estimarRecorrido } from './api.js';
import { CLAVE_SOLICITUD, CLAVE_SOLICITUDES } from './queries.js';
import type { DatosCancelacionSolicitud, DatosEstimacion, DatosSolicitud } from './tipos.js';

interface VariablesSolicitud {
  datos: DatosSolicitud;
  claveIdempotencia: string;
}

interface VariablesCancelacion {
  solicitudId: string;
  datos: DatosCancelacionSolicitud;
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
