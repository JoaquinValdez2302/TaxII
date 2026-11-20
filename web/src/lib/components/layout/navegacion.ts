import {
  CarFront,
  CirclePlus,
  ClipboardList,
  Clock,
  LayoutDashboard,
  Route,
  ShieldCheck,
  User,
  Users
} from '@lucide/svelte';
import type { LucideIcon } from '@lucide/svelte';
import type { Rol } from '$lib/api/tipos.js';

export interface ItemNavegacion {
  etiqueta: string;
  icono: LucideIcon;
  ruta?: string;
  proximamente?: boolean;
}

/**
 * Navegación por rol. Sólo las rutas que ya existen llevan `ruta`; el resto se
 * muestra como “Próximamente” sin generar enlaces muertos.
 */
export function navegacionParaRol(rol: Rol): ItemNavegacion[] {
  switch (rol) {
    case 'pasajero':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/pasajero' },
        { etiqueta: 'Pedir viaje', icono: CirclePlus, proximamente: true },
        { etiqueta: 'Historial', icono: Clock, proximamente: true },
        { etiqueta: 'Perfil', icono: User, proximamente: true }
      ];
    case 'chofer':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/chofer' },
        { etiqueta: 'Ofertas', icono: ClipboardList, proximamente: true },
        { etiqueta: 'Viaje activo', icono: Route, proximamente: true },
        { etiqueta: 'Historial', icono: Clock, proximamente: true },
        { etiqueta: 'Vehículos', icono: CarFront, proximamente: true },
        { etiqueta: 'Perfil', icono: User, proximamente: true }
      ];
    case 'operador':
      return [{ etiqueta: 'Viajes', icono: Route, ruta: '/operador' }];
    case 'administrador':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/admin' },
        { etiqueta: 'Conductores', icono: ShieldCheck, proximamente: true },
        { etiqueta: 'Usuarios', icono: Users, proximamente: true }
      ];
  }
}
