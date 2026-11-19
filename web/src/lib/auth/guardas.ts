import { goto } from '$app/navigation';
import type { Rol } from '$lib/api/tipos.js';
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

export interface ResultadoGuardia {
  permitido: boolean;
  redirigirA?: string;
}

/**
 * Evalúa si el usuario actual puede entrar a una ruta.
 * Es UX: la autorización real la hace siempre el backend.
 */
export function evaluarGuardia(roles?: Rol[]): ResultadoGuardia {
  if (!sesion.inicializada) {
    return { permitido: false };
  }
  if (!sesion.estaAutenticado) {
    return { permitido: false, redirigirA: '/login' };
  }
  if (roles && roles.length > 0 && !tieneRol(...roles)) {
    return { permitido: false, redirigirA: '/' };
  }
  return { permitido: true };
}

/** Aplica una guardia de rol y redirige si corresponde. */
export async function aplicarGuardia(roles?: Rol[]): Promise<boolean> {
  const resultado = evaluarGuardia(roles);
  if (resultado.permitido) {
    return true;
  }
  if (resultado.redirigirA) {
    await goto(resultado.redirigirA);
  }
  return false;
}
