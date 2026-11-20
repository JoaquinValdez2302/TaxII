import type {
  DocumentoConductor,
  EstadoHabilitacion,
  EstadoOperativo,
  PerfilConductor,
  TipoDocumento,
  VehiculoConductor
} from './tipos.js';
import type { components } from '$lib/api/tipos.generated.js';

export const ETIQUETAS_HABILITACION: Record<EstadoHabilitacion, string> = {
  pendiente: 'Pendiente',
  observado: 'Observado',
  habilitado: 'Habilitado',
  suspendido: 'Suspendido',
  rechazado: 'Rechazado'
};

export const CLASES_HABILITACION: Record<EstadoHabilitacion, string> = {
  pendiente: 'border-amber-200 bg-amber-50 text-amber-900',
  observado: 'border-orange-200 bg-orange-50 text-orange-900',
  habilitado: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  suspendido: 'border-destructive/30 bg-destructive/10 text-destructive',
  rechazado: 'border-destructive/30 bg-destructive/10 text-destructive'
};

export const ETIQUETAS_OPERATIVO: Record<EstadoOperativo, string> = {
  desconectado: 'Desconectado',
  no_disponible: 'Conectado, no disponible',
  disponible: 'Disponible',
  reservado: 'Reservado',
  ocupado: 'Ocupado'
};

export const CLASES_OPERATIVO: Record<EstadoOperativo, string> = {
  desconectado: 'border-muted bg-muted text-muted-foreground',
  no_disponible: 'border-sky-200 bg-sky-50 text-sky-800',
  disponible: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  reservado: 'border-amber-200 bg-amber-50 text-amber-900',
  ocupado: 'border-destructive/30 bg-destructive/10 text-destructive'
};

export const ETIQUETAS_DOCUMENTO: Record<TipoDocumento, string> = {
  licencia: 'Licencia de conducir',
  seguro: 'Seguro del vehículo',
  cedula: 'Cédula verde'
};

export function hoyISO(ahora = new Date()): string {
  return ahora.toISOString().slice(0, 10);
}

export function documentoVigente(fecha: string, hoy = hoyISO()): boolean {
  return fecha >= hoy;
}

export function etiquetaVigencia(fecha: string, hoy = hoyISO()): 'Vigente' | 'Vencido' {
  return documentoVigente(fecha, hoy) ? 'Vigente' : 'Vencido';
}

export function documentoDe(
  documentos: DocumentoConductor[],
  tipo: TipoDocumento,
  vehiculoId: string | null = null
): DocumentoConductor | null {
  return (
    documentos.find(
      (documento) => documento.tipo === tipo && documento.vehiculoId === vehiculoId
    ) ?? null
  );
}

export function vehiculosAprobados(vehiculos: VehiculoConductor[]): VehiculoConductor[] {
  return vehiculos.filter((vehiculo) => vehiculo.estadoHabilitacion === 'habilitado');
}

export interface BloqueoDisponibilidad {
  codigo: string;
  mensaje: string;
}

type UsuarioEstado = components['schemas']['EstadoUsuario'];

export function bloqueosDisponibilidad({
  usuarioEstado,
  perfil,
  vehiculos,
  documentos,
  vehiculoId
}: {
  usuarioEstado: UsuarioEstado;
  perfil: PerfilConductor;
  vehiculos: VehiculoConductor[];
  documentos: DocumentoConductor[];
  vehiculoId: string | null;
}): BloqueoDisponibilidad[] {
  const bloqueos: BloqueoDisponibilidad[] = [];

  if (usuarioEstado !== 'activo') {
    bloqueos.push({
      codigo: 'IDENTIDAD_NO_HABILITADA',
      mensaje: 'La cuenta de identidad está bloqueada. No podés ponerte disponible.'
    });
  }

  if (perfil.estadoHabilitacion !== 'habilitado') {
    bloqueos.push({
      codigo: 'CONDUCTOR_NO_HABILITADO',
      mensaje: `El perfil del conductor está ${ETIQUETAS_HABILITACION[
        perfil.estadoHabilitacion
      ].toLowerCase()}. Esperando habilitación administrativa.`
    });
  }

  const aprobados = vehiculosAprobados(vehiculos);
  if (aprobados.length === 0) {
    bloqueos.push({
      codigo: 'VEHICULO_NO_APTO',
      mensaje: 'No tenés un vehículo habilitado. Cargá uno y esperá la revisión administrativa.'
    });
    return bloqueos;
  }

  const seleccionado =
    (vehiculoId ? aprobados.find((vehiculo) => vehiculo.id === vehiculoId) : null) ?? aprobados[0];

  if (vehiculoId && !aprobados.some((vehiculo) => vehiculo.id === vehiculoId)) {
    bloqueos.push({
      codigo: 'VEHICULO_NO_APTO',
      mensaje: 'El vehículo elegido no está habilitado.'
    });
  }

  const licencia = documentoDe(documentos, 'licencia', null);
  if (!licencia || !documentoVigente(licencia.venceEn)) {
    bloqueos.push({
      codigo: 'LICENCIA_NO_VIGENTE',
      mensaje: 'La licencia de conducir no está registrada o está vencida.'
    });
  }

  for (const tipo of ['seguro', 'cedula'] as const) {
    const documento = documentoDe(documentos, tipo, seleccionado.id);
    if (!documento || !documentoVigente(documento.venceEn)) {
      bloqueos.push({
        codigo: 'DOCUMENTACION_NO_VIGENTE',
        mensaje: `${ETIQUETAS_DOCUMENTO[tipo]} del vehículo ${seleccionado.patente} no está registrado o está vencido.`
      });
    }
  }

  return bloqueos;
}

export function estadoOperativoBloqueado(estado: EstadoOperativo): boolean {
  return estado === 'reservado' || estado === 'ocupado';
}
