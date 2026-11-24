import {
  CarFront,
  CirclePlus,
  ClipboardList,
  Clock,
  CreditCard,
  FileText,
  LayoutDashboard,
  MapPin,
  Receipt,
  Route,
  ShieldCheck,
  Star,
  User,
  Users,
  Wallet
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
        { etiqueta: 'Viaje compartido', icono: Users, ruta: '/pasajero/compartidos' },
        { etiqueta: 'Historial', icono: Clock, ruta: '/pasajero/historial' },
        { etiqueta: 'Pagos', icono: CreditCard, ruta: '/pasajero/pagos' },
        { etiqueta: 'Perfil', icono: User, ruta: '/pasajero/perfil' }
      ];
    case 'chofer':
      return [
        { etiqueta: 'Inicio', icono: LayoutDashboard, ruta: '/chofer' },
        { etiqueta: 'Ofertas', icono: ClipboardList, ruta: '/chofer/ofertas' },
        { etiqueta: 'Viaje activo', icono: Route, ruta: '/chofer/viaje' },
        { etiqueta: 'Historial', icono: Clock, ruta: '/chofer/historial' },
        { etiqueta: 'Calificaciones', icono: Star, ruta: '/chofer/calificaciones' },
        { etiqueta: 'Liquidaciones', icono: Wallet, ruta: '/chofer/liquidaciones' },
        { etiqueta: 'Ubicación', icono: MapPin, ruta: '/chofer/ubicacion' },
        { etiqueta: 'Vehículos', icono: CarFront, ruta: '/chofer/vehiculos' },
        { etiqueta: 'Documentos', icono: FileText, ruta: '/chofer/documentos' },
        { etiqueta: 'Perfil', icono: User, ruta: '/chofer/perfil' }
      ];
    case 'operador':
      return [
        { etiqueta: 'Viajes', icono: Route, ruta: '/operador' },
        { etiqueta: 'Tarifas', icono: Receipt, ruta: '/operador/tarifas' }
      ];
    case 'administrador':
      // El panel reúne conductores, vehículos y cuentas en pestañas; las
      // tarifas tienen su propia página con parámetros, historial de órdenes
      // y liquidaciones.
      return [
        { etiqueta: 'Administración', icono: ShieldCheck, ruta: '/admin' },
        { etiqueta: 'Tarifas', icono: Receipt, ruta: '/admin/tarifas' }
      ];
  }
}
