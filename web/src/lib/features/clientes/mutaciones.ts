import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { actualizarUsuario } from '$lib/auth/sesion.svelte.js';
import {
  actualizarDireccionFrecuente,
  actualizarPreferenciasCliente,
  calificarConductor,
  crearDireccionFrecuente,
  eliminarDireccionFrecuente,
  guardarPerfilCliente
} from './api.js';
import {
  CLAVE_CALIFICACIONES_CLIENTE,
  CLAVE_DIRECCIONES,
  CLAVE_ESTADO_CUENTA,
  CLAVE_PERFIL_CLIENTE,
  CLAVE_PREFERENCIAS
} from './queries.js';
import type {
  CalificacionConductor,
  DatosCalificacionCrear,
  DatosDireccionActualizar,
  DatosDireccionCrear,
  DatosPerfilCliente,
  DatosPreferenciasActualizar,
  DireccionFrecuente
} from './tipos.js';

interface VariablesPerfil {
  datos: DatosPerfilCliente;
  claveIdempotencia: string;
}

interface VariablesCrearDireccion {
  datos: DatosDireccionCrear;
  claveIdempotencia: string;
}

interface VariablesActualizarDireccion {
  id: string;
  datos: DatosDireccionActualizar;
}

interface VariablesCalificacion {
  datos: DatosCalificacionCrear;
  claveIdempotencia: string;
}

function actualizarLista(
  actuales: DireccionFrecuente[] | undefined,
  transformar: (direcciones: DireccionFrecuente[]) => DireccionFrecuente[]
): DireccionFrecuente[] {
  return transformar(actuales ?? []);
}

export function usarMutacionPerfilCliente() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesPerfil) =>
      guardarPerfilCliente(datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_PERFIL_CLIENTE, respuesta);
      actualizarUsuario(respuesta.usuario);
      void cliente.invalidateQueries({ queryKey: CLAVE_ESTADO_CUENTA });
      // Si el perfil recién se creó, estas consultas estaban en 404.
      void cliente.invalidateQueries({ queryKey: CLAVE_DIRECCIONES });
      void cliente.invalidateQueries({ queryKey: CLAVE_PREFERENCIAS });
    }
  }));
}

export function usarMutacionCrearDireccion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesCrearDireccion) =>
      crearDireccionFrecuente(datos, claveIdempotencia),
    onSuccess: (direccion) => {
      cliente.setQueryData<DireccionFrecuente[]>(CLAVE_DIRECCIONES, (actuales) =>
        actualizarLista(actuales, (direcciones) => [...direcciones, direccion])
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_DIRECCIONES });
    }
  }));
}

export function usarMutacionActualizarDireccion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ id, datos }: VariablesActualizarDireccion) =>
      actualizarDireccionFrecuente(id, datos),
    onSuccess: (direccion) => {
      cliente.setQueryData<DireccionFrecuente[]>(CLAVE_DIRECCIONES, (actuales) =>
        actualizarLista(actuales, (direcciones) =>
          direcciones.map((actual) => (actual.id === direccion.id ? direccion : actual))
        )
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_DIRECCIONES });
    }
  }));
}

export function usarMutacionEliminarDireccion() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: (direccionId: string) => eliminarDireccionFrecuente(direccionId),
    onSuccess: (_resultado, direccionId) => {
      cliente.setQueryData<DireccionFrecuente[]>(CLAVE_DIRECCIONES, (actuales) =>
        actualizarLista(actuales, (direcciones) =>
          direcciones.filter((actual) => actual.id !== direccionId)
        )
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_DIRECCIONES });
    }
  }));
}

export function usarMutacionPreferenciasCliente() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: (datos: DatosPreferenciasActualizar) => actualizarPreferenciasCliente(datos),
    onSuccess: (preferencias) => {
      cliente.setQueryData(CLAVE_PREFERENCIAS, preferencias);
      // Mantiene la caché fresca sin disparar un refetch inmediato.
      void cliente.invalidateQueries({
        queryKey: CLAVE_PREFERENCIAS,
        refetchType: 'none'
      });
    }
  }));
}

export function usarMutacionCalificarConductor() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesCalificacion) =>
      calificarConductor(datos, claveIdempotencia),
    onSuccess: (calificacion) => {
      cliente.setQueryData<CalificacionConductor[]>(CLAVE_CALIFICACIONES_CLIENTE, (actuales) => [
        ...(actuales ?? []),
        calificacion
      ]);
      void cliente.invalidateQueries({
        queryKey: CLAVE_CALIFICACIONES_CLIENTE,
        refetchType: 'none'
      });
    }
  }));
}
