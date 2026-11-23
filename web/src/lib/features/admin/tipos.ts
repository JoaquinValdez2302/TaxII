import type { components } from '$lib/api/tipos.generated.js';

export type ConductorAdministracion = components['schemas']['ConductorAdministracion'];
export type VehiculoAdministracion = components['schemas']['VehiculoAdministracion'];
export type ListaConductoresAdministracion =
  components['schemas']['ListaConductoresAdministracion'];
export type ListaVehiculosAdministracion = components['schemas']['ListaVehiculosAdministracion'];

export type EstadoHabilitacion = ConductorAdministracion['estadoHabilitacion'];
export type EstadoOperativo = ConductorAdministracion['estadoOperativo'];
export type EstadoUsuario = NonNullable<ConductorAdministracion['estadoUsuario']>;
export type TipoVehiculo = VehiculoAdministracion['tipo'];

/** Cuerpo aceptado por ambos `PATCH .../habilitacion`. */
export type RevisionHabilitacionEntrada = components['schemas']['RevisionHabilitacionEntrada'];
export type PerfilConductor = components['schemas']['PerfilConductor'];
export type VehiculoConductor = components['schemas']['VehiculoConductor'];

/**
 * Respuestas de los `PATCH`. El contrato generado las expone como
 * `Disponibilidad200` y `Vehiculo200`; ambas son `{ perfil }` y `{ vehiculo }`.
 */
export interface RespuestaRevisionConductor {
  perfil: PerfilConductor;
}

export interface RespuestaRevisionVehiculo {
  vehiculo: VehiculoConductor;
}

export const ESTADOS_HABILITACION = [
  'pendiente',
  'observado',
  'habilitado',
  'suspendido',
  'rechazado'
] as const;

export const ESTADOS_OPERATIVOS = [
  'desconectado',
  'no_disponible',
  'disponible',
  'reservado',
  'ocupado'
] as const;

/** «Todas» se traduce a «sin filtro»: el parámetro no se envía. */
export type EstadoHabilitacionFiltro = 'todas' | EstadoHabilitacion;
export type EstadoOperativoFiltro = 'todos' | EstadoOperativo;

export interface FiltrosConductoresAdmin {
  estadoHabilitacion?: EstadoHabilitacion;
  estadoOperativo?: EstadoOperativo;
}

export interface FiltrosVehiculosAdmin {
  estadoHabilitacion?: EstadoHabilitacion;
  conductorUsuarioId?: string;
}
