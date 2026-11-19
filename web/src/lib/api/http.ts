import { renovarSesion } from '$lib/auth/refresco.js';
import { obtenerTokenAcceso } from '$lib/auth/tokens.js';
import { BASE_API } from './constantes.js';
import { analizarError, crearErrorDeRed, ErrorApi } from './errores.js';

export interface OpcionesSolicitud extends Omit<RequestInit, 'body'> {
  /** Cuerpo serializado como JSON. */
  cuerpo?: unknown;
  /** Clave de idempotencia; se conserva en los reintentos. */
  idempotencyKey?: string;
  /** Evita intentar refrescar la sesión (por ejemplo, en el propio login). */
  permitirRefresco?: boolean;
}

/**
 * Cliente HTTP de la API TaxII.
 *
 * - base `/api`;
 * - JSON de entrada y salida;
 * - `Authorization: Bearer` si hay token en memoria;
 * - en un 401 renueva la sesión una sola vez (single-flight) y reintenta;
 * - normaliza `{ error: { codigo, mensaje, detalles, requestId } }`;
 * - `204 No Content` devuelve `undefined`.
 */
export function solicitar<T>(ruta: string, opciones: OpcionesSolicitud = {}): Promise<T> {
  return ejecutarSolicitud<T>(ruta, opciones, false);
}

/** Variante para endpoints que responden `204 No Content`. */
export async function solicitarSinContenido(
  ruta: string,
  opciones: OpcionesSolicitud = {}
): Promise<void> {
  await solicitar<undefined>(ruta, opciones);
}

async function ejecutarSolicitud<T>(
  ruta: string,
  opciones: OpcionesSolicitud,
  yaReintentado: boolean
): Promise<T> {
  const {
    cuerpo,
    idempotencyKey,
    permitirRefresco = true,
    headers: headersIniciales,
    ...init
  } = opciones;

  const headers = new Headers(headersIniciales);
  headers.set('Accept', 'application/json');
  if (cuerpo !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = obtenerTokenAcceso();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE_API}${ruta}`, {
      ...init,
      headers,
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
    });
  } catch (error) {
    if (esCancelacion(error)) {
      throw error;
    }
    throw crearErrorDeRed();
  }

  if (respuesta.status === 401 && permitirRefresco && !yaReintentado) {
    const sesion = await renovarSesion();
    if (sesion) {
      return ejecutarSolicitud<T>(ruta, opciones, true);
    }
  }

  if (!respuesta.ok) {
    throw await analizarError(respuesta);
  }

  if (respuesta.status === 204) {
    return undefined as T;
  }

  const texto = await respuesta.text();
  if (!texto) {
    return undefined as T;
  }

  try {
    return JSON.parse(texto) as T;
  } catch {
    throw new ErrorApi({
      estado: respuesta.status,
      codigo: 'RESPUESTA_INVALIDA',
      mensaje: 'El servidor devolvió una respuesta que no se pudo interpretar.'
    });
  }
}

function esCancelacion(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** Descarga una respuesta binaria autenticada (comprobantes, exports). */
export async function solicitarBlob(ruta: string, opciones: OpcionesSolicitud = {}): Promise<Blob> {
  const {
    cuerpo,
    idempotencyKey,
    permitirRefresco: _permitirRefresco,
    headers: headersIniciales,
    ...init
  } = opciones;
  const headers = new Headers(headersIniciales);
  if (cuerpo !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const token = obtenerTokenAcceso();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  const respuesta = await fetch(`${BASE_API}${ruta}`, {
    ...init,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });

  if (!respuesta.ok) {
    throw await analizarError(respuesta);
  }
  return respuesta.blob();
}
