import type { components } from '$lib/api/tipos.generated.js';

export type Viaje = components['schemas']['Viaje'];
export type SolicitudOperacion = components['schemas']['SolicitudOperacion'];
export type ListaViajesOperacion = components['schemas']['ListaViajesOperacion'];
export type ListaSolicitudesOperacion = components['schemas']['ListaSolicitudesOperacion'];

export type EstadoFiltroViaje = components['parameters']['EstadoViajeOperacion'];
export type EstadoFiltroSolicitud = components['parameters']['EstadoSolicitudOperacion'];

export interface FiltrosViajesOperacion {
  estado: EstadoFiltroViaje;
  conductorUsuarioId?: string;
  clienteUsuarioId?: string;
}

export interface FiltrosSolicitudesOperacion {
  estado: EstadoFiltroSolicitud;
  clienteUsuarioId?: string;
}
