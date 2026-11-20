import { solicitar, solicitarSinContenido } from '$lib/api/http.js';
import type { CredencialesInicioSesion, Sesion, Usuario } from '$lib/api/tipos.js';
import { clienteConsultas } from '$lib/query/cliente.js';
import { renovarSesion } from './refresco.js';
import { establecerTokens, hayTokenRefresco, limpiarTokens } from './tokens.js';

let usuario = $state<Usuario | null>(null);
let inicializada = $state(false);
let inicializacionEnCurso: Promise<void> | null = null;

/**
 * Estado reactivo de la sesión.
 *
 * El token de acceso vive en memoria; el de refresco en `sessionStorage`.
 * Al arrancar, si hay refresco, se restaura la sesión antes de renderizar.
 */
export const sesion = {
  get usuario(): Usuario | null {
    return usuario;
  },
  get inicializada(): boolean {
    return inicializada;
  },
  get estaAutenticado(): boolean {
    return usuario !== null;
  }
};

/** Restaura la sesión una sola vez por arranque de la aplicación. */
export function inicializarSesion(): Promise<void> {
  if (!inicializacionEnCurso) {
    inicializacionEnCurso = restaurarSesion();
  }
  return inicializacionEnCurso;
}

async function restaurarSesion(): Promise<void> {
  try {
    if (hayTokenRefresco()) {
      const renovada = await renovarSesion();
      if (renovada) {
        usuario = renovada.usuario;
      }
    }
  } finally {
    inicializada = true;
  }
}

export async function iniciarSesion(credenciales: CredencialesInicioSesion): Promise<Usuario> {
  const respuesta = await solicitar<Sesion>('/auth/login', {
    method: 'POST',
    cuerpo: credenciales,
    permitirRefresco: false
  });

  // Nunca reutilizar datos de una sesión anterior en la misma pestaña.
  clienteConsultas.clear();
  establecerTokens(respuesta.tokens);
  usuario = respuesta.usuario;
  inicializada = true;
  return respuesta.usuario;
}

/**
 * Cierra la sesión local aunque el backend falle: primero se invalida el
 * estado del cliente y nunca se propagan tokens en el error.
 */
export async function cerrarSesion(): Promise<void> {
  try {
    await solicitarSinContenido('/auth/logout', {
      method: 'POST',
      cuerpo: {},
      permitirRefresco: false
    });
  } catch {
    // La sesión local se limpia igualmente.
  } finally {
    limpiarSesion();
  }
}

/** Reconcilia el usuario con la respuesta autoritativa de `/auth/me`. */
export function actualizarUsuario(nuevoUsuario: Usuario): void {
  usuario = nuevoUsuario;
}

/**
 * Limpia tokens, usuario reactivo y toda la caché de consultas.
 * No toca `inicializada` para que el layout raíz no vuelva a mostrar la
 * pantalla de restauración después de un logout.
 */
export function limpiarSesion(): void {
  limpiarTokens();
  usuario = null;
  clienteConsultas.clear();
}

/** Sólo para tests: reinicia el estado reactivo del módulo. */
export function reiniciarSesionParaPruebas(): void {
  usuario = null;
  inicializada = false;
  inicializacionEnCurso = null;
  limpiarSesion();
}
