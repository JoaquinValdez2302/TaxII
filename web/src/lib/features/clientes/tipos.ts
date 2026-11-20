import type { components } from '$lib/api/tipos.generated.js';

export type PerfilCliente = components['schemas']['PerfilCliente'];
export type RespuestaPerfilCliente = components['schemas']['PerfilClienteRespuesta'];
export type DatosPerfilCliente = components['schemas']['PerfilClienteActualizar'];
export type EstadoCuentaCliente = components['schemas']['EstadoCuentaCliente'];
export type DireccionFrecuente = components['schemas']['DireccionFrecuente'];
export type DatosDireccionCrear = components['schemas']['DireccionCrear'];
export type DatosDireccionActualizar = components['schemas']['DireccionActualizar'];
export type PreferenciasCliente = components['schemas']['PreferenciasCliente'];
export type DatosPreferenciasActualizar = components['schemas']['PreferenciasActualizar'];

export type DireccionTipo = DireccionFrecuente['tipo'];
export type TipoVehiculo = PreferenciasCliente['tipoVehiculo'];
export type CanalComunicacion = PreferenciasCliente['canalComunicacion'];
