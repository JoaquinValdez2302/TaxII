export interface DetalleError {
  campo?: string;
  mensaje?: string;
}

export interface CuerpoError {
  codigo: string;
  mensaje: string;
  detalles?: DetalleError[];
  requestId?: string;
}

interface OpcionesErrorApi {
  estado: number;
  codigo: string;
  mensaje: string;
  detalles?: DetalleError[];
  requestId?: string;
  reintentarDespues?: number;
}

/** Error normalizado de la API. Nunca contiene stack traces del backend. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string;
  readonly mensaje: string;
  readonly detalles: DetalleError[];
  readonly requestId?: string;
  /** Segundos a esperar cuando el backend respondió 429. */
  readonly reintentarDespues?: number;

  constructor({
    estado,
    codigo,
    mensaje,
    detalles = [],
    requestId,
    reintentarDespues
  }: OpcionesErrorApi) {
    super(mensaje);
    this.name = 'ErrorApi';
    this.estado = estado;
    this.codigo = codigo;
    this.mensaje = mensaje;
    this.detalles = detalles;
    this.requestId = requestId;
    this.reintentarDespues = reintentarDespues;
  }

  get esDeRed(): boolean {
    return this.estado === 0;
  }

  /** Errores por campo listos para pintar al lado de cada input. */
  erroresDeCampo(): Record<string, string> {
    const resultado: Record<string, string> = {};
    for (const detalle of this.detalles) {
      if (detalle.campo && detalle.mensaje && !resultado[detalle.campo]) {
        resultado[detalle.campo] = detalle.mensaje;
      }
    }
    return resultado;
  }
}

export function esErrorApi(valor: unknown): valor is ErrorApi {
  return valor instanceof ErrorApi;
}

export function crearErrorDeRed(): ErrorApi {
  return new ErrorApi({
    estado: 0,
    codigo: 'ERROR_DE_RED',
    mensaje: 'No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.'
  });
}

export async function analizarError(respuesta: Response): Promise<ErrorApi> {
  const reintentarDespues = leerSegundosDeEspera(respuesta);

  let cuerpo: unknown = null;
  const texto = await respuesta.text().catch(() => '');
  if (texto) {
    try {
      cuerpo = JSON.parse(texto) as unknown;
    } catch {
      cuerpo = null;
    }
  }

  const error = extraerCuerpoError(cuerpo);
  if (error) {
    return new ErrorApi({
      estado: respuesta.status,
      codigo: error.codigo,
      mensaje: error.mensaje,
      detalles: error.detalles,
      requestId: error.requestId,
      reintentarDespues
    });
  }

  return new ErrorApi({
    estado: respuesta.status,
    codigo: codigoPorEstado(respuesta.status),
    mensaje: mensajePorEstado(respuesta.status),
    reintentarDespues
  });
}

function leerSegundosDeEspera(respuesta: Response): number | undefined {
  const valor = respuesta.headers.get('retry-after');
  if (!valor) {
    return undefined;
  }
  const segundos = Number.parseInt(valor, 10);
  return Number.isFinite(segundos) && segundos >= 0 ? segundos : undefined;
}

function extraerCuerpoError(valor: unknown): CuerpoError | null {
  if (!esObjeto(valor)) {
    return null;
  }
  const contenedor = valor.error;
  if (!esObjeto(contenedor)) {
    return null;
  }
  if (typeof contenedor.codigo !== 'string' || typeof contenedor.mensaje !== 'string') {
    return null;
  }

  const detalles = Array.isArray(contenedor.detalles)
    ? contenedor.detalles.flatMap((detalle): DetalleError[] => {
        if (!esObjeto(detalle)) {
          return [];
        }
        const limpio: DetalleError = {};
        if (typeof detalle.campo === 'string') {
          limpio.campo = detalle.campo;
        }
        if (typeof detalle.mensaje === 'string') {
          limpio.mensaje = detalle.mensaje;
        }
        return [limpio];
      })
    : undefined;

  return {
    codigo: contenedor.codigo,
    mensaje: contenedor.mensaje,
    detalles,
    requestId: typeof contenedor.requestId === 'string' ? contenedor.requestId : undefined
  };
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null;
}

function codigoPorEstado(estado: number): string {
  switch (estado) {
    case 400:
      return 'DATOS_INVALIDOS';
    case 401:
      return 'NO_AUTENTICADO';
    case 403:
      return 'SIN_PERMISO';
    case 404:
      return 'NO_ENCONTRADO';
    case 409:
      return 'CONFLICTO';
    case 429:
      return 'DEMASIADAS_SOLICITUDES';
    default:
      return estado >= 500 ? 'ERROR_DEL_SERVIDOR' : 'ERROR_DESCONOCIDO';
  }
}

function mensajePorEstado(estado: number): string {
  switch (estado) {
    case 400:
      return 'La petición contiene datos inválidos.';
    case 401:
      return 'Tu sesión venció. Iniciá sesión nuevamente.';
    case 403:
      return 'No tenés permisos para realizar esta acción.';
    case 404:
      return 'No se encontró el recurso solicitado.';
    case 409:
      return 'La operación entró en conflicto con el estado actual.';
    case 429:
      return 'Hiciste demasiadas solicitudes. Esperá unos segundos e intentá de nuevo.';
    default:
      return estado >= 500
        ? 'El servidor no pudo completar la operación. Intentá más tarde.'
        : 'Ocurrió un error inesperado.';
  }
}
