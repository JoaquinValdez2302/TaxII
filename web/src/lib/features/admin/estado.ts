import {
  CLASES_HABILITACION,
  CLASES_OPERATIVO,
  ETIQUETAS_HABILITACION,
  ETIQUETAS_OPERATIVO
} from '$lib/features/conductores/estado.js';
import type {
  EstadoCuentaFiltro,
  EstadoCuentaUsuario,
  EstadoHabilitacion,
  EstadoHabilitacionFiltro,
  EstadoOperativo,
  EstadoOperativoFiltro,
  EstadoUsuario,
  FiltrosUsuariosAdmin,
  RolUsuario,
  RolUsuarioFiltro,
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

export const ETIQUETAS_ROL: Record<RolUsuario, string> = {
  pasajero: 'Pasajero',
  chofer: 'Chofer',
  operador: 'Operador',
  administrador: 'Administrador'
};

export const CLASES_ROL: Record<RolUsuario, string> = {
  pasajero: 'border-sky-200 bg-sky-50 text-sky-800',
  chofer: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  operador: 'border-amber-200 bg-amber-50 text-amber-900',
  administrador: 'border-purple-200 bg-purple-50 text-purple-800'
};

export const ETIQUETAS_ESTADO_CUENTA: Record<EstadoCuentaUsuario, string> = {
  activo: 'Cuenta activa',
  bloqueado: 'Cuenta bloqueada'
};

export const CLASES_ESTADO_CUENTA: Record<EstadoCuentaUsuario, string> = {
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

export const OPCIONES_ROL_FILTRO: { valor: RolUsuarioFiltro; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'pasajero', etiqueta: ETIQUETAS_ROL.pasajero },
  { valor: 'chofer', etiqueta: ETIQUETAS_ROL.chofer },
  { valor: 'operador', etiqueta: ETIQUETAS_ROL.operador },
  { valor: 'administrador', etiqueta: ETIQUETAS_ROL.administrador }
];

export const OPCIONES_ESTADO_CUENTA_FILTRO: {
  valor: EstadoCuentaFiltro;
  etiqueta: string;
}[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'activo', etiqueta: ETIQUETAS_ESTADO_CUENTA.activo },
  { valor: 'bloqueado', etiqueta: ETIQUETAS_ESTADO_CUENTA.bloqueado }
];

/** Roles ofrecidos en el alta administrativa (los cuatro). */
export const OPCIONES_ROL_ALTA: { valor: RolUsuario; etiqueta: string }[] = [
  { valor: 'pasajero', etiqueta: ETIQUETAS_ROL.pasajero },
  { valor: 'chofer', etiqueta: ETIQUETAS_ROL.chofer },
  { valor: 'operador', etiqueta: ETIQUETAS_ROL.operador },
  { valor: 'administrador', etiqueta: ETIQUETAS_ROL.administrador }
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

/** Texto del listado vacío según el filtro que esté aplicado. */
export function vacioUsuarios(filtros: FiltrosUsuariosAdmin): TextoVacio {
  if (filtros.buscar) {
    return {
      titulo: `No encontramos cuentas para «${filtros.buscar}»`,
      descripcion: 'Probá con otro nombre o email, o limpiá los filtros para ver todas las cuentas.'
    };
  }
  if (filtros.rol || filtros.estado) {
    return {
      titulo: 'No hay cuentas que coincidan con los filtros',
      descripcion: 'Cambiá el rol o el estado, o limpiá los filtros para ver todas las cuentas.'
    };
  }
  return {
    titulo: 'No hay cuentas registradas',
    descripcion: 'Cuando se registre una persona, su cuenta va a aparecer en este listado.'
  };
}

export function etiquetaHabilitacion(estado: EstadoHabilitacion): string {
  return ETIQUETAS_HABILITACION[estado];
}

export function etiquetaOperativo(estado: EstadoOperativo): string {
  return ETIQUETAS_OPERATIVO[estado];
}
