import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import {
  actualizarVehiculoConductor,
  crearVehiculoConductor,
  establecerDisponibilidadConductor,
  guardarDocumentoVehiculo,
  guardarLicenciaConductor,
  guardarPerfilConductor
} from './api.js';
import {
  CLAVE_DOCUMENTOS_CONDUCTOR,
  CLAVE_PERFIL_CONDUCTOR,
  CLAVE_VEHICULOS_CONDUCTOR
} from './queries.js';
import type {
  DatosDisponibilidad,
  DatosDocumentoConductor,
  DatosPerfilConductor,
  DatosVehiculo,
  DocumentoConductor,
  RespuestaPerfilConductor,
  TipoDocumentoVehiculo,
  VehiculoConductor
} from './tipos.js';

interface VariablesPerfil {
  datos: DatosPerfilConductor;
  claveIdempotencia: string;
}

interface VariablesVehiculoCrear {
  datos: DatosVehiculo;
  claveIdempotencia: string;
}

interface VariablesVehiculoActualizar {
  vehiculoId: string;
  datos: DatosVehiculo;
  claveIdempotencia: string;
}

interface VariablesLicencia {
  datos: DatosDocumentoConductor;
  claveIdempotencia: string;
}

interface VariablesDocumentoVehiculo {
  vehiculoId: string;
  tipo: TipoDocumentoVehiculo;
  datos: DatosDocumentoConductor;
  claveIdempotencia: string;
}

interface VariablesDisponibilidad {
  datos: DatosDisponibilidad;
  claveIdempotencia: string;
}

function actualizarListaVehiculos(
  actuales: VehiculoConductor[] | undefined,
  actualizar: (vehiculos: VehiculoConductor[]) => VehiculoConductor[]
): VehiculoConductor[] {
  return actualizar(actuales ?? []);
}

export function usarMutacionPerfilConductor() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesPerfil) =>
      guardarPerfilConductor(datos, claveIdempotencia),
    onSuccess: (respuesta) => {
      cliente.setQueryData(CLAVE_PERFIL_CONDUCTOR, respuesta);
    }
  }));
}

export function usarMutacionCrearVehiculo() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesVehiculoCrear) =>
      crearVehiculoConductor(datos, claveIdempotencia),
    onSuccess: (vehiculo) => {
      cliente.setQueryData<VehiculoConductor[]>(CLAVE_VEHICULOS_CONDUCTOR, (actuales) =>
        actualizarListaVehiculos(actuales, (vehiculos) => [...vehiculos, vehiculo])
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_VEHICULOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    }
  }));
}

export function usarMutacionActualizarVehiculo() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ vehiculoId, datos, claveIdempotencia }: VariablesVehiculoActualizar) =>
      actualizarVehiculoConductor(vehiculoId, datos, claveIdempotencia),
    onSuccess: (vehiculo) => {
      cliente.setQueryData<VehiculoConductor[]>(CLAVE_VEHICULOS_CONDUCTOR, (actuales) =>
        actualizarListaVehiculos(actuales, (vehiculos) =>
          vehiculos.map((actual) => (actual.id === vehiculo.id ? vehiculo : actual))
        )
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_VEHICULOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    }
  }));
}

export function usarMutacionLicencia() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesLicencia) =>
      guardarLicenciaConductor(datos, claveIdempotencia),
    onSuccess: (documento) => {
      cliente.setQueryData<DocumentoConductor[]>(CLAVE_DOCUMENTOS_CONDUCTOR, (actuales) => [
        ...(actuales ?? []).filter(
          (actual) =>
            !(actual.tipo === documento.tipo && actual.vehiculoId === documento.vehiculoId)
        ),
        documento
      ]);
      void cliente.invalidateQueries({ queryKey: CLAVE_DOCUMENTOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_VEHICULOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    }
  }));
}

export function usarMutacionDocumentoVehiculo() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ vehiculoId, tipo, datos, claveIdempotencia }: VariablesDocumentoVehiculo) =>
      guardarDocumentoVehiculo(vehiculoId, tipo, datos, claveIdempotencia),
    onSuccess: (documento) => {
      cliente.setQueryData<DocumentoConductor[]>(CLAVE_DOCUMENTOS_CONDUCTOR, (actuales) => [
        ...(actuales ?? []).filter(
          (actual) =>
            !(actual.tipo === documento.tipo && actual.vehiculoId === documento.vehiculoId)
        ),
        documento
      ]);
      void cliente.invalidateQueries({ queryKey: CLAVE_DOCUMENTOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_VEHICULOS_CONDUCTOR });
      void cliente.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    }
  }));
}

export function usarMutacionDisponibilidad() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesDisponibilidad) =>
      establecerDisponibilidadConductor(datos, claveIdempotencia),
    onSuccess: (perfil) => {
      cliente.setQueryData<RespuestaPerfilConductor>(CLAVE_PERFIL_CONDUCTOR, (actuales) =>
        actuales ? { ...actuales, perfil } : actuales
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_PERFIL_CONDUCTOR });
    }
  }));
}
