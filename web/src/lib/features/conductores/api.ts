import { solicitar } from '$lib/api/http.js';
import type {
  CalificacionCliente,
  DatosDisponibilidad,
  DatosDocumentoConductor,
  DatosPerfilConductor,
  DatosVehiculo,
  DocumentoConductor,
  HistorialViajesConductor,
  PerfilConductor,
  RespuestaPerfilConductor,
  RevisionHabilitacion,
  TipoDocumentoVehiculo,
  VehiculoConductor
} from './tipos.js';

interface RespuestaVehiculo {
  vehiculo: VehiculoConductor;
}

interface ListaVehiculos {
  vehiculos: VehiculoConductor[];
}

interface RespuestaDocumento {
  documento: DocumentoConductor;
}

interface ListaDocumentos {
  documentos: DocumentoConductor[];
}

interface ListaRevisiones {
  revisiones: RevisionHabilitacion[];
}

interface ListaCalificaciones {
  calificaciones: CalificacionCliente[];
}

interface RespuestaPerfil {
  perfil: PerfilConductor;
}

export function obtenerPerfilConductor(): Promise<RespuestaPerfilConductor> {
  return solicitar<RespuestaPerfilConductor>('/conductores/me');
}

export function guardarPerfilConductor(
  datos: DatosPerfilConductor,
  claveIdempotencia: string
): Promise<RespuestaPerfilConductor> {
  return solicitar<RespuestaPerfilConductor>('/conductores/me', {
    method: 'PUT',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
}

export async function listarVehiculosConductor(): Promise<VehiculoConductor[]> {
  const respuesta = await solicitar<ListaVehiculos>('/conductores/me/vehiculos');
  return respuesta.vehiculos;
}

export async function crearVehiculoConductor(
  datos: DatosVehiculo,
  claveIdempotencia: string
): Promise<VehiculoConductor> {
  const respuesta = await solicitar<RespuestaVehiculo>('/conductores/me/vehiculos', {
    method: 'POST',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.vehiculo;
}

export async function actualizarVehiculoConductor(
  vehiculoId: string,
  datos: DatosVehiculo,
  claveIdempotencia: string
): Promise<VehiculoConductor> {
  const respuesta = await solicitar<RespuestaVehiculo>(
    `/conductores/me/vehiculos/${encodeURIComponent(vehiculoId)}`,
    {
      method: 'PATCH',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
  return respuesta.vehiculo;
}

export async function listarDocumentosConductor(): Promise<DocumentoConductor[]> {
  const respuesta = await solicitar<ListaDocumentos>('/conductores/me/documentos');
  return respuesta.documentos;
}

export async function guardarLicenciaConductor(
  datos: DatosDocumentoConductor,
  claveIdempotencia: string
): Promise<DocumentoConductor> {
  const respuesta = await solicitar<RespuestaDocumento>('/conductores/me/documentos/licencia', {
    method: 'PUT',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.documento;
}

export async function guardarDocumentoVehiculo(
  vehiculoId: string,
  tipo: TipoDocumentoVehiculo,
  datos: DatosDocumentoConductor,
  claveIdempotencia: string
): Promise<DocumentoConductor> {
  const respuesta = await solicitar<RespuestaDocumento>(
    `/conductores/me/vehiculos/${encodeURIComponent(vehiculoId)}/documentos/${tipo}`,
    {
      method: 'PUT',
      cuerpo: datos,
      idempotencyKey: claveIdempotencia
    }
  );
  return respuesta.documento;
}

export async function establecerDisponibilidadConductor(
  datos: DatosDisponibilidad,
  claveIdempotencia: string
): Promise<PerfilConductor> {
  const respuesta = await solicitar<RespuestaPerfil>('/conductores/me/disponibilidad', {
    method: 'PUT',
    cuerpo: datos,
    idempotencyKey: claveIdempotencia
  });
  return respuesta.perfil;
}

export async function listarRevisionesConductor(): Promise<RevisionHabilitacion[]> {
  const respuesta = await solicitar<ListaRevisiones>('/conductores/me/revisiones');
  return respuesta.revisiones;
}

/**
 * Historial propio del chofer. El backend ordena por `creadoEn DESC` y devuelve
 * un cursor de desplazamiento; la respuesta no incluye `total`.
 */
export function listarHistorialConductor({
  limite = 20,
  cursor
}: { limite?: number; cursor?: string | null } = {}): Promise<HistorialViajesConductor> {
  const parametros = new URLSearchParams({ limite: String(limite) });
  if (cursor !== undefined && cursor !== null) {
    parametros.set('cursor', cursor);
  }
  return solicitar<HistorialViajesConductor>(`/conductores/me/viajes?${parametros.toString()}`);
}

/**
 * Calificaciones que el chofer autenticado registró a pasajeros. No existe un
 * endpoint para las calificaciones que el chofer recibe.
 */
export async function listarCalificacionesConductor(): Promise<CalificacionCliente[]> {
  const respuesta = await solicitar<ListaCalificaciones>('/conductores/me/calificaciones');
  return respuesta.calificaciones;
}
