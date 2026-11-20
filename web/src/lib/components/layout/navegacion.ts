import {
  CarFront,
  CirclePlus,
  ClipboardList,
  Clock,
  FileText,
  LayoutDashboard,
  MapPin,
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
const RUTAS_INICIO = new Set(['/pasajero', '/chofer', '/operador', '/admin']);

export function itemNavegacionActivo(item: ItemNavegacion, rutaActual: string): boolean {
  if (!item.ruta) {
    return false;
  }
  if (rutaActual === item.ruta) {
    return true;
  }
  // Las páginas de inicio no quedan activas al entrar a una subruta.
  if (RUTAS_INICIO.has(item.ruta)) {
    return false;
  }
  return rutaActual.startsWith(`${item.ruta}/`);
}

export function navegacionParaRol(rol: Rol): ItemNavegacion[] {
  switch (rol) {
    case 'pasajero':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/pasajero' },
        { etiqueta: 'Pedir viaje', icono: CirclePlus, ruta: '/pasajero/pedir' },
        { etiqueta: 'Historial', icono: Clock, ruta: '/pasajero/historial' },
        { etiqueta: 'Perfil', icono: User, ruta: '/pasajero/perfil' }
      ];
    case 'chofer':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/chofer' },
        { etiqueta: 'Ofertas', icono: ClipboardList, ruta: '/chofer/ofertas' },
        { etiqueta: 'Viaje activo', icono: Route, proximamente: true },
        { etiqueta: 'Historial', icono: Clock, proximamente: true },
        { etiqueta: 'Ubicación', icono: MapPin, ruta: '/chofer/ubicacion' },
        { etiqueta: 'Vehículos', icono: CarFront, ruta: '/chofer/vehiculos' },
        { etiqueta: 'Documentos', icono: FileText, ruta: '/chofer/documentos' },
        { etiqueta: 'Perfil', icono: User, ruta: '/chofer/perfil' }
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
