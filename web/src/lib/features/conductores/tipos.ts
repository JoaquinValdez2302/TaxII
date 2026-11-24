import type { components } from '$lib/api/tipos.generated.js';

export type PerfilConductor = components['schemas']['PerfilConductor'];
export type RespuestaPerfilConductor = components['schemas']['RespuestaPerfilConductor'];
export type DatosPerfilConductor = components['schemas']['PerfilConductorEntrada'];
export type VehiculoConductor = components['schemas']['VehiculoConductor'];
export type DatosVehiculo = components['schemas']['VehiculoConductorEntrada'];
export type VehiculoParcial = components['schemas']['VehiculoConductorParcial'];
export type DocumentoConductor = components['schemas']['DocumentoConductor'];
export type DatosDocumentoConductor = components['schemas']['DocumentoConductorEntrada'];
export type RevisionHabilitacion = components['schemas']['RevisionHabilitacion'];
export type CalificacionCliente = components['schemas']['CalificacionCliente'];
export type ViajeHistorial = components['schemas']['ViajeHistorial'];
export type HistorialViajesConductor = components['schemas']['HistorialViajesConductor'];
export type DatosDisponibilidad = components['schemas']['DisponibilidadConductorEntrada'];
export type EstadoHabilitacion = PerfilConductor['estadoHabilitacion'];
export type EstadoOperativo = PerfilConductor['estadoOperativo'];
export type TipoDocumento = DocumentoConductor['tipo'];
export type TipoDocumentoVehiculo = Extract<TipoDocumento, 'seguro' | 'cedula'>;
