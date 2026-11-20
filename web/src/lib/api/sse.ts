import { renovarSesion } from '$lib/auth/refresco.js';
import { obtenerTokenAcceso } from '$lib/auth/tokens.js';
import { BASE_API } from './constantes.js';
import { analizarError, ErrorApi } from './errores.js';

export interface MarcoSse {
  id?: string;
  evento: string;
  datos: string;
}

export interface EventoSse<T = unknown> {
  id?: string;
  evento: string;
  datos: T;
}

/**
 * Analizador incremental de `text/event-stream`.
 *
 * Acepta fragmentos arbitrarios (los cortes de red no respetan líneas), ignora
 * comentarios (`:`), une varias líneas `data:` con `\n` y despacha un evento
 * por cada línea en blanco. Mantiene el último `id` como exige el protocolo.
 */
export class AnalizadorSse {
  private buffer = '';
  private id: string | undefined;
  private evento: string | undefined;
  private datos: string[] = [];

  empujar(fragmento: string): MarcoSse[] {
    this.buffer += fragmento;
    const marcos: MarcoSse[] = [];

    let indice = this.buffer.indexOf('\n');
    while (indice !== -1) {
      let linea = this.buffer.slice(0, indice);
      this.buffer = this.buffer.slice(indice + 1);
      if (linea.endsWith('\r')) {
        linea = linea.slice(0, -1);
      }
      const marco = this.procesarLinea(linea);
      if (marco) {
        marcos.push(marco);
      }
      indice = this.buffer.indexOf('\n');
    }

    return marcos;
  }

  /** Despacha un evento pendiente si el flujo terminó sin línea en blanco. */
  finalizar(): MarcoSse[] {
    if (this.buffer) {
      let linea = this.buffer;
      this.buffer = '';
      if (linea.endsWith('\r')) {
        linea = linea.slice(0, -1);
      }
      const marco = this.procesarLinea(linea);
      if (marco) {
        return [marco];
      }
    }
    const marco = this.despachar();
    return marco ? [marco] : [];
  }

  private procesarLinea(linea: string): MarcoSse | null {
    if (linea === '') {
      return this.despachar();
    }
    if (linea.startsWith(':')) {
      return null;
    }

    const dosPuntos = linea.indexOf(':');
    const campo = dosPuntos === -1 ? linea : linea.slice(0, dosPuntos);
    let valor = dosPuntos === -1 ? '' : linea.slice(dosPuntos + 1);
    if (valor.startsWith(' ')) {
      valor = valor.slice(1);
    }

    switch (campo) {
      case 'id':
        if (!valor.includes('\u0000')) {
          this.id = valor;
        }
        break;
      case 'event':
        this.evento = valor;
        break;
      case 'data':
        this.datos.push(valor);
        break;
      default:
        // `retry` y campos desconocidos se ignoran; el backoff lo maneja el cliente.
        break;
    }

    return null;
  }

  private despachar(): MarcoSse | null {
    if (this.datos.length === 0) {
      this.evento = undefined;
      return null;
    }

    const marco: MarcoSse = {
      id: this.id,
      evento: this.evento ?? 'message',
      datos: this.datos.join('\n')
    };
    this.datos = [];
    this.evento = undefined;
    return marco;
  }
}

/** Atajo para tests y flujos ya buffereados. */
export function parsearSse(texto: string): MarcoSse[] {
  const analizador = new AnalizadorSse();
  return [...analizador.empujar(texto), ...analizador.finalizar()];
}

export interface OpcionesSuscripcionSse<T> {
  /** Ruta relativa a `/api`, por ejemplo `/viajes/<id>/eventos`. */
  onEvento: (evento: EventoSse<T>) => void;
  /** Última secuencia recibida antes de reconectar. */
  lastEventId?: string;
  signal?: AbortSignal;
  token?: () => string | null;
  onError?: (error: unknown) => void;
  /** Se invoca cuando el stream HTTP quedó abierto. */
  onConectado?: () => void;
  /** Se invoca antes de esperar el backoff e intentar de nuevo. */
  onReconectando?: (intento: number, error: unknown) => void;
  /** Se invoca una sola vez cuando el cliente deja de leer el stream. */
  onCerrado?: () => void;
  maxReintentos?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
}

/**
 * Cliente SSE por `fetch` con streaming.
 *
 * `EventSource` no sirve porque el backend exige `Authorization: Bearer`.
 * Reintenta con backoff exponencial, reenvía `Last-Event-ID` y refresca la
 * sesión una vez si recibe 401. El snapshot llega como primer evento `snapshot`.
 */
export async function suscribirSse<T>(
  ruta: string,
  opciones: OpcionesSuscripcionSse<T>
): Promise<void> {
  const {
    onEvento,
    lastEventId,
    signal,
    token = obtenerTokenAcceso,
    onError,
    onConectado,
    onReconectando,
    onCerrado,
    maxReintentos = Number.POSITIVE_INFINITY,
    backoffBaseMs = 1_000,
    backoffMaxMs = 30_000
  } = opciones;

  let ultimoId = lastEventId;
  let intento = 0;
  let refrescoIntentado = false;
  let cerrado = false;

  function cerrar(): void {
    if (cerrado) {
      return;
    }
    cerrado = true;
    onCerrado?.();
  }

  while (!signal?.aborted) {
    try {
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        'Cache-Control': 'no-cache'
      };
      const acceso = token();
      if (acceso) {
        headers.Authorization = `Bearer ${acceso}`;
      }
      if (ultimoId !== undefined) {
        headers['Last-Event-ID'] = ultimoId;
      }

      const respuesta = await fetch(`${BASE_API}${ruta}`, { headers, signal });

      if (respuesta.status === 401) {
        if (refrescoIntentado) {
          throw await analizarError(respuesta);
        }
        refrescoIntentado = true;
        const sesion = await renovarSesion();
        if (!sesion) {
          throw await analizarError(respuesta);
        }
        continue;
      }

      if (!respuesta.ok) {
        throw await analizarError(respuesta);
      }
      if (!respuesta.body) {
        throw new ErrorApi({
          estado: respuesta.status,
          codigo: 'FLUJO_SSE_INVALIDO',
          mensaje: 'El servidor no devolvió un flujo de eventos.'
        });
      }

      intento = 0;
      refrescoIntentado = false;
      onConectado?.();
      const lector = respuesta.body.getReader();
      const decodificador = new TextDecoder();
      const analizador = new AnalizadorSse();

      try {
        while (!signal?.aborted) {
          const { done, value } = await lector.read();
          if (done) {
            break;
          }
          const fragmento = decodificador.decode(value, { stream: true });
          for (const marco of analizador.empujar(fragmento)) {
            emitir(marco);
          }
        }
        for (const marco of analizador.finalizar()) {
          emitir(marco);
        }
      } finally {
        lector.releaseLock();
      }

      function emitir(marco: MarcoSse): void {
        if (marco.id !== undefined) {
          ultimoId = marco.id;
        }
        onEvento(convertirEvento<T>(marco));
      }
    } catch (error) {
      if (signal?.aborted || esCancelacion(error)) {
        cerrar();
        return;
      }
      // Errores definitivos de autorización/ruta: no tiene sentido reintentar.
      if (esErrorNoReintentable(error)) {
        onError?.(error);
        cerrar();
        return;
      }
      onError?.(error);
      onReconectando?.(intento + 1, error);
    }

    if (signal?.aborted) {
      cerrar();
      return;
    }
    intento += 1;
    if (intento > maxReintentos) {
      cerrar();
      return;
    }
    await esperar(esperaConJitter(intento, backoffBaseMs, backoffMaxMs), signal);
  }

  cerrar();
}

function convertirEvento<T>(marco: MarcoSse): EventoSse<T> {
  let datos: unknown = marco.datos;
  if (marco.datos) {
    try {
      datos = JSON.parse(marco.datos) as unknown;
    } catch {
      datos = marco.datos;
    }
  }
  return { id: marco.id, evento: marco.evento, datos: datos as T };
}

function esErrorNoReintentable(error: unknown): boolean {
  if (!(error instanceof ErrorApi)) {
    return false;
  }
  if (error.esDeRed || error.estado === 429) {
    return false;
  }
  return error.estado >= 400 && error.estado < 500 && error.estado !== 408;
}

function esCancelacion(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function esperaConJitter(intento: number, baseMs: number, maxMs: number): number {
  const exponencial = Math.min(maxMs, baseMs * 2 ** Math.max(0, intento - 1));
  const jitter = exponencial * 0.2 * Math.random();
  return Math.round(exponencial + jitter);
}

function esperar(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    if (signal?.aborted) {
      resolver();
      return;
    }
    const temporizador = setTimeout(() => {
      signal?.removeEventListener('abort', alAbortar);
      resolver();
    }, ms);
    function alAbortar(): void {
      clearTimeout(temporizador);
      resolver();
    }
    signal?.addEventListener('abort', alAbortar, { once: true });
  });
}
