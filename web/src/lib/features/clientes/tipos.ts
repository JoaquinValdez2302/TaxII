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

export type PuntoDespacho = components['schemas']['PuntoDespacho'];
export type EstimacionViaje = components['schemas']['EstimacionViaje'];
export type RecorridoViaje = components['schemas']['RecorridoViaje'];
export type EstadoViaje = 'asignado' | 'arribado' | 'en_curso' | 'finalizado' | 'cancelado';

/**
 * El backend devuelve más campos que el `ViajeResumen` del OpenAPI. Se refleja
 * la forma real de `servicioViajes.aVistaDeViaje`.
 */
export type ViajeHistorial = Omit<
  components['schemas']['ViajeResumen'],
  'estado' | 'finalizadoEn'
> & {
  estado: EstadoViaje;
  origen: PuntoDespacho;
  destino: PuntoDespacho;
  estimacion: EstimacionViaje;
  recorrido: RecorridoViaje | null;
  capacidadPasajeros: number;
  creadoEn: string;
  finalizadoEn: string | null;
};

export type HistorialViajesRespuesta = {
  viajes: ViajeHistorial[];
  siguienteCursor: string | null;
};

export type CalificacionConductor = components['schemas']['CalificacionConductor'];
export type DatosCalificacionCrear = components['schemas']['CalificacionCrear'];
