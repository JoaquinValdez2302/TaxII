import type { Tokens } from '$lib/api/tipos.js';

const CLAVE_REFRESCO = 'taxii.refresco';

let tokenAcceso: string | null = null;

function almacenamiento(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    // Navegación privada o almacenamiento bloqueado: la sesión dura lo que la pestaña.
    return null;
  }
}

export function obtenerTokenAcceso(): string | null {
  return tokenAcceso;
}

export function obtenerTokenRefresco(): string | null {
  return almacenamiento()?.getItem(CLAVE_REFRESCO) ?? null;
}

export function hayTokenRefresco(): boolean {
  return obtenerTokenRefresco() !== null;
}

/**
 * Guarda los tokens de una sesión. El acceso vive sólo en memoria; el refresco
 * en `sessionStorage` para poder restaurar la sesión al recargar la pestaña.
 */
export function establecerTokens(tokens: Tokens): void {
  tokenAcceso = tokens.acceso;
  try {
    almacenamiento()?.setItem(CLAVE_REFRESCO, tokens.refresco);
  } catch {
    // Si el navegador rechaza el almacenamiento, la sesión sigue en memoria.
  }
}

export function limpiarTokens(): void {
  tokenAcceso = null;
  try {
    almacenamiento()?.removeItem(CLAVE_REFRESCO);
  } catch {
    // Nada que limpiar si el almacenamiento no está disponible.
  }
}

/** Sólo para tests: evita que el estado en memoria sobreviva entre casos. */
export function reiniciarTokensParaPruebas(): void {
  tokenAcceso = null;
}
