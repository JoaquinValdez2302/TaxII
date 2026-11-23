import type { components } from '$lib/api/tipos.generated.js';

export type ConductorAdministracion = components['schemas']['ConductorAdministracion'];
export type VehiculoAdministracion = components['schemas']['VehiculoAdministracion'];
export type UsuarioAdministracion = components['schemas']['UsuarioAdministracion'];
export type ListaConductoresAdministracion =
  components['schemas']['ListaConductoresAdministracion'];
export type ListaVehiculosAdministracion = components['schemas']['ListaVehiculosAdministracion'];
export type ListaUsuariosAdministracion = components['schemas']['ListaUsuariosAdministracion'];

export type EstadoHabilitacion = ConductorAdministracion['estadoHabilitacion'];
export type EstadoOperativo = ConductorAdministracion['estadoOperativo'];
export type EstadoUsuario = NonNullable<ConductorAdministracion['estadoUsuario']>;
export type TipoVehiculo = VehiculoAdministracion['tipo'];

/** Cuerpo aceptado por ambos `PATCH .../habilitacion`. */
export type RevisionHabilitacionEntrada = components['schemas']['RevisionHabilitacionEntrada'];
export type PerfilConductor = components['schemas']['PerfilConductor'];
export type VehiculoConductor = components['schemas']['VehiculoConductor'];

/** Cuenta tal como la expone el listado administrativo. */
export type RolUsuario = UsuarioAdministracion['rol'];
export type EstadoCuentaUsuario = UsuarioAdministracion['estado'];

/** Cuerpo de `POST /admin/usuarios` (el contrato lo llama `AltaDeUsuario`). */
export type AltaUsuarioEntrada = components['schemas']['AltaDeUsuario'];
/** Cuerpo de `PATCH /auth/usuarios/{id}/estado`. */
export type CambioEstadoEntrada = components['schemas']['CambioEstado'];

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

export const ROLES_USUARIO = ['pasajero', 'chofer', 'operador', 'administrador'] as const;

export const ESTADOS_CUENTA_USUARIO = ['activo', 'bloqueado'] as const;

/** «Todos» se traduce a «sin filtro»: el parámetro no se envía. */
export type RolUsuarioFiltro = 'todos' | RolUsuario;
export type EstadoCuentaFiltro = 'todos' | EstadoCuentaUsuario;

export interface FiltrosUsuariosAdmin {
  rol?: RolUsuario;
  estado?: EstadoCuentaUsuario;
  buscar?: string;
}
