import { goto } from '$app/navigation';
import { esErrorApi } from '$lib/api/errores.js';
import type { Rol } from '$lib/api/tipos.js';
import { rolDeRuta, rutaInicioPorRol } from './rutas.js';
import { sesion } from './sesion.svelte.js';

const ETIQUETAS_ROL: Record<Rol, string> = {
  pasajero: 'Pasajero',
  chofer: 'Chofer',
  operador: 'Operador',
  administrador: 'Administrador'
};

export function etiquetaRol(rol: Rol): string {
  return ETIQUETAS_ROL[rol] ?? rol;
}

export function tieneRol(...roles: Rol[]): boolean {
  if (!sesion.usuario) {
    return false;
  }
  return roles.length === 0 || roles.includes(sesion.usuario.rol);
}

export function rutaLoginConDestino(rutaActual: string): string {
  return `/login?redirigir=${encodeURIComponent(rutaActual || '/')}`;
}

export interface EstadoAccesoApp {
  inicializada: boolean;
  autenticado: boolean;
  rol: Rol | null;
  rutaActual: string;
}

export type AccionAccesoApp =
  | { tipo: 'esperar' }
  | { tipo: 'login'; redirigir: string }
  | { tipo: 'redirigir'; ruta: string }
  | { tipo: 'permitido' };

/**
 * Decide qué hacer al entrar al área autenticada.
 * Es UX: la autorización real la valida siempre el backend.
 */
export function evaluarAccesoApp(estado: EstadoAccesoApp): AccionAccesoApp {
  if (!estado.inicializada) {
    return { tipo: 'esperar' };
  }

  if (!estado.autenticado || !estado.rol) {
    return { tipo: 'login', redirigir: rutaLoginConDestino(estado.rutaActual) };
  }

  const rolRequerido = rolDeRuta(estado.rutaActual);
  if (rolRequerido && rolRequerido !== estado.rol) {
    return { tipo: 'redirigir', ruta: rutaInicioPorRol(estado.rol) };
  }

  return { tipo: 'permitido' };
}

export function esErrorNoAutenticado(error: unknown): boolean {
  return esErrorApi(error) && error.estado === 401;
}

/** Aplica una guardia de rol y redirige si corresponde. */
export async function aplicarGuardia(roles?: Rol[]): Promise<boolean> {
  if (!sesion.inicializada) {
    return false;
  }

  const resultado = evaluarAccesoApp({
    inicializada: sesion.inicializada,
    autenticado: sesion.estaAutenticado,
    rol: sesion.usuario?.rol ?? null,
    rutaActual: typeof window !== 'undefined' ? window.location.pathname : '/'
  });

  if (resultado.tipo === 'login') {
    await goto(resultado.redirigir);
    return false;
  }

  if (resultado.tipo === 'redirigir') {
    await goto(resultado.ruta);
    return false;
  }

  if (roles && roles.length > 0 && !tieneRol(...roles)) {
    await goto(sesion.usuario ? rutaInicioPorRol(sesion.usuario.rol) : '/login');
    return false;
  }

  return resultado.tipo === 'permitido';
}
