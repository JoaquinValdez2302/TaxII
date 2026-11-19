import { BASE_API } from '$lib/api/constantes.js';
import type { Sesion } from '$lib/api/tipos.js';
import { establecerTokens, limpiarTokens, obtenerTokenRefresco } from './tokens.js';

let renovacionEnCurso: Promise<Sesion | null> | null = null;

/**
 * Renueva la sesión usando el token de refresco. Es *single-flight*: si varias
 * peticiones reciben 401 a la vez, todas esperan la misma renovación.
 *
 * Devuelve la sesión nueva o `null` si no hay refresco o el backend lo rechazó.
 */
export function renovarSesion(): Promise<Sesion | null> {
  if (!renovacionEnCurso) {
    renovacionEnCurso = ejecutarRenovacion().finally(() => {
      renovacionEnCurso = null;
    });
  }
  return renovacionEnCurso;
}

async function ejecutarRenovacion(): Promise<Sesion | null> {
  const refresco = obtenerTokenRefresco();
  if (!refresco) {
    return null;
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE_API}/auth/refresh`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresco })
    });
  } catch {
    return null;
  }

  if (!respuesta.ok) {
    // Token inválido, expirado o reutilizado: la sesión ya no es recuperable.
    limpiarTokens();
    return null;
  }

  let sesion: Sesion;
  try {
    sesion = (await respuesta.json()) as Sesion;
  } catch {
    limpiarTokens();
    return null;
  }

  if (!sesion?.tokens?.acceso || !sesion?.tokens?.refresco) {
    limpiarTokens();
    return null;
  }

  establecerTokens(sesion.tokens);
  return sesion;
}
