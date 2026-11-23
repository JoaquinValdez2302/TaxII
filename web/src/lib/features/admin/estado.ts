import {
  CLASES_HABILITACION,
  CLASES_OPERATIVO,
  ETIQUETAS_HABILITACION,
  ETIQUETAS_OPERATIVO
} from '$lib/features/conductores/estado.js';
import type {
  EstadoHabilitacion,
  EstadoHabilitacionFiltro,
  EstadoOperativo,
  EstadoOperativoFiltro,
  EstadoUsuario,
  TipoVehiculo
} from './tipos.js';

/** Los mismos badges que ve el conductor, para que la decisión se lea igual en ambos lados. */
export { CLASES_HABILITACION, CLASES_OPERATIVO, ETIQUETAS_HABILITACION, ETIQUETAS_OPERATIVO };

export const ETIQUETAS_ESTADO_USUARIO: Record<EstadoUsuario, string> = {
  activo: 'Cuenta activa',
  bloqueado: 'Cuenta bloqueada'
};

export const CLASES_ESTADO_USUARIO: Record<EstadoUsuario, string> = {
  activo: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  bloqueado: 'border-destructive/30 bg-destructive/10 text-destructive'
};

export const ETIQUETAS_TIPO_VEHICULO: Record<TipoVehiculo, string> = {
  auto: 'Auto',
  moto: 'Moto'
};

export const ETIQUETAS_DOCUMENTO: Record<'licencia' | 'seguro' | 'cedula' | 'completa', string> = {
  licencia: 'Licencia',
  seguro: 'Seguro',
  cedula: 'Cédula',
  completa: 'Documentación'
};

export function etiquetaVigencia(vigente: boolean): string {
  return vigente ? 'Vigente' : 'Vencida';
}

export const OPCIONES_HABILITACION: { valor: EstadoHabilitacionFiltro; etiqueta: string }[] = [
  { valor: 'todas', etiqueta: 'Todas' },
  { valor: 'pendiente', etiqueta: ETIQUETAS_HABILITACION.pendiente },
  { valor: 'observado', etiqueta: ETIQUETAS_HABILITACION.observado },
  { valor: 'habilitado', etiqueta: ETIQUETAS_HABILITACION.habilitado },
  { valor: 'suspendido', etiqueta: ETIQUETAS_HABILITACION.suspendido },
  { valor: 'rechazado', etiqueta: ETIQUETAS_HABILITACION.rechazado }
];

export const OPCIONES_OPERATIVO: { valor: EstadoOperativoFiltro; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'desconectado', etiqueta: ETIQUETAS_OPERATIVO.desconectado },
  { valor: 'no_disponible', etiqueta: ETIQUETAS_OPERATIVO.no_disponible },
  { valor: 'disponible', etiqueta: ETIQUETAS_OPERATIVO.disponible },
  { valor: 'reservado', etiqueta: ETIQUETAS_OPERATIVO.reservado },
  { valor: 'ocupado', etiqueta: ETIQUETAS_OPERATIVO.ocupado }
];

interface TextoVacio {
  titulo: string;
  descripcion: string;
}

export const VACIO_CONDUCTORES: Record<EstadoHabilitacionFiltro, TextoVacio> = {
  todas: {
    titulo: 'No hay conductores registrados',
    descripcion: 'Cuando alguien cree su perfil de conductor, va a aparecer en esta cola.'
  },
  pendiente: {
    titulo: 'No hay conductores pendientes',
    descripcion: 'No queda ningún perfil esperando la revisión administrativa.'
  },
  observado: {
    titulo: 'No hay conductores observados',
    descripcion: 'Los perfiles con observaciones abiertas van a aparecer acá.'
  },
  habilitado: {
    titulo: 'No hay conductores habilitados',
    descripcion: 'Los perfiles aprobados van a aparecer acá.'
  },
  suspendido: {
    titulo: 'No hay conductores suspendidos',
    descripcion: 'Las suspensiones vigentes van a aparecer acá.'
  },
  rechazado: {
    titulo: 'No hay conductores rechazados',
    descripcion: 'Los perfiles rechazados van a aparecer acá para su seguimiento.'
  }
};

export const VACIO_VEHICULOS: Record<EstadoHabilitacionFiltro, TextoVacio> = {
  todas: {
    titulo: 'No hay vehículos registrados',
    descripcion: 'Cuando un conductor cargue un vehículo, va a aparecer en esta cola.'
  },
  pendiente: {
    titulo: 'No hay vehículos pendientes',
    descripcion: 'No queda ningún vehículo esperando la revisión administrativa.'
  },
  observado: {
    titulo: 'No hay vehículos observados',
    descripcion: 'Los vehículos con observaciones abiertas van a aparecer acá.'
  },
  habilitado: {
    titulo: 'No hay vehículos habilitados',
    descripcion: 'Los vehículos aprobados van a aparecer acá.'
  },
  suspendido: {
    titulo: 'No hay vehículos suspendidos',
    descripcion: 'Los vehículos suspendidos van a aparecer acá.'
  },
  rechazado: {
    titulo: 'No hay vehículos rechazados',
    descripcion: 'Los vehículos rechazados van a aparecer acá para su seguimiento.'
  }
};

export function etiquetaHabilitacion(estado: EstadoHabilitacion): string {
  return ETIQUETAS_HABILITACION[estado];
}

export function etiquetaOperativo(estado: EstadoOperativo): string {
  return ETIQUETAS_OPERATIVO[estado];
}
