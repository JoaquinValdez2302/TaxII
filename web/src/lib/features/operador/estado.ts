import { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE } from '$lib/features/viajes/estado.js';
import type { EstadoFiltroSolicitud, EstadoFiltroViaje, SolicitudOperacion } from './tipos.js';

export { CLASES_ESTADO_VIAJE, ETIQUETAS_ESTADO_VIAJE };

export type EstadoSolicitud = SolicitudOperacion['estado'];

export const ETIQUETAS_ESTADO_SOLICITUD: Record<EstadoSolicitud, string> = {
  buscando: 'Buscando conductor',
  asignada: 'Conductor asignado',
  sin_conductores: 'Sin conductores',
  cancelada: 'Cancelada',
  completada: 'Completada'
};

export const CLASES_ESTADO_SOLICITUD: Record<EstadoSolicitud, string> = {
  buscando: 'border-sky-200 bg-sky-50 text-sky-800',
  asignada: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  sin_conductores: 'border-amber-200 bg-amber-50 text-amber-900',
  cancelada: 'border-muted bg-muted text-muted-foreground',
  completada: 'border-indigo-200 bg-indigo-50 text-indigo-800'
};

export const OPCIONES_ESTADO_VIAJES: EstadoFiltroViaje[] = [
  'activo',
  'finalizado',
  'cancelado',
  'todos'
];

export const ETIQUETAS_FILTRO_VIAJES: Record<EstadoFiltroViaje, string> = {
  activo: 'Activos',
  finalizado: 'Finalizados',
  cancelado: 'Cancelados',
  todos: 'Todos'
};

export const OPCIONES_ESTADO_SOLICITUDES: EstadoFiltroSolicitud[] = [
  'buscando',
  'activas',
  'asignada',
  'sin_conductores',
  'cancelada',
  'todas'
];

export const ETIQUETAS_FILTRO_SOLICITUDES: Record<EstadoFiltroSolicitud, string> = {
  buscando: 'Buscando',
  activas: 'Activas',
  asignada: 'Asignadas',
  sin_conductores: 'Sin conductores',
  cancelada: 'Canceladas',
  todas: 'Todas'
};

interface TextoVacio {
  titulo: string;
  descripcion: string;
}

export const VACIO_VIAJES: Record<EstadoFiltroViaje, TextoVacio> = {
  activo: {
    titulo: 'No hay viajes activos',
    descripcion: 'Cuando un viaje esté asignado, arribado o en curso, va a aparecer en esta cola.'
  },
  finalizado: {
    titulo: 'No hay viajes finalizados',
    descripcion: 'Los viajes que terminen van a aparecer acá con su fecha de finalización.'
  },
  cancelado: {
    titulo: 'No hay viajes cancelados',
    descripcion:
      'Los viajes cancelados por el cliente, el conductor o un operador van a aparecer acá.'
  },
  todos: {
    titulo: 'No hay viajes registrados',
    descripcion: 'Todavía no se abrió ningún viaje en la plataforma.'
  }
};

export const VACIO_SOLICITUDES: Record<EstadoFiltroSolicitud, TextoVacio> = {
  buscando: {
    titulo: 'No hay solicitudes en búsqueda',
    descripcion: 'Las solicitudes esperando un conductor van a aparecer acá.'
  },
  activas: {
    titulo: 'No hay solicitudes activas',
    descripcion: 'Las solicitudes en búsqueda o ya asignadas van a aparecer acá.'
  },
  asignada: {
    titulo: 'No hay solicitudes asignadas',
    descripcion: 'Las solicitudes que consiguieron conductor van a aparecer acá.'
  },
  sin_conductores: {
    titulo: 'No hay solicitudes sin conductores',
    descripcion:
      'Las búsquedas agotadas sin ofertas aceptadas van a aparecer acá para su seguimiento.'
  },
  cancelada: {
    titulo: 'No hay solicitudes canceladas',
    descripcion: 'Las solicitudes canceladas por el pasajero van a aparecer acá.'
  },
  todas: {
    titulo: 'No hay solicitudes registradas',
    descripcion: 'Todavía no se creó ninguna solicitud de despacho.'
  }
};
