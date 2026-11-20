import type { components } from '$lib/api/tipos.generated.js';
import type {
  DocumentoConductor,
  PerfilConductor,
  RespuestaPerfilConductor,
  RevisionHabilitacion,
  VehiculoConductor
} from '$lib/features/conductores/tipos.js';
import type { Usuario } from '$lib/api/tipos.js';

export const USUARIO_CHOFER: Usuario = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'chofer@ejemplo.com',
  nombre: 'Chofer de Prueba',
  rol: 'chofer',
  estado: 'activo',
  creadoEn: '2026-01-01T00:00:00.000Z'
};

export const PERFIL_PENDIENTE: PerfilConductor = {
  id: '00000000-0000-4000-8000-000000000300',
  usuarioId: USUARIO_CHOFER.id,
  telefono: '+54 11 5555-1234',
  biografia: 'Conductor con experiencia.',
  estadoHabilitacion: 'pendiente',
  motivoHabilitacion: null,
  estadoOperativo: 'desconectado',
  vehiculoActivoId: null,
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

export const PERFIL_HABILITADO: PerfilConductor = {
  ...PERFIL_PENDIENTE,
  estadoHabilitacion: 'habilitado',
  actualizadoEn: '2026-01-02T00:00:00.000Z'
};

export const PERFIL_DISPONIBLE: PerfilConductor = {
  ...PERFIL_HABILITADO,
  estadoOperativo: 'disponible',
  vehiculoActivoId: '00000000-0000-4000-8000-000000000310',
  actualizadoEn: '2026-01-03T00:00:00.000Z'
};

export const VEHICULO_PENDIENTE: VehiculoConductor = {
  id: '00000000-0000-4000-8000-000000000310',
  conductorId: PERFIL_PENDIENTE.id,
  tipo: 'auto',
  patente: 'AB123CD',
  marca: 'Toyota',
  modelo: 'Corolla',
  anio: 2020,
  capacidadPasajeros: 4,
  accesible: false,
  estadoHabilitacion: 'pendiente',
  motivoHabilitacion: null,
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

export const VEHICULO_HABILITADO: VehiculoConductor = {
  ...VEHICULO_PENDIENTE,
  id: '00000000-0000-4000-8000-000000000311',
  patente: 'AC456DE',
  estadoHabilitacion: 'habilitado',
  actualizadoEn: '2026-01-02T00:00:00.000Z'
};

export const DOCUMENTO_LICENCIA_VENCIDA: DocumentoConductor = {
  id: '00000000-0000-4000-8000-000000000320',
  conductorId: PERFIL_PENDIENTE.id,
  vehiculoId: null,
  tipo: 'licencia',
  referencia: 'LIC-001',
  venceEn: '2025-01-01',
  actualizadoEn: '2025-01-01T00:00:00.000Z'
};

export const DOCUMENTO_LICENCIA_VIGENTE: DocumentoConductor = {
  ...DOCUMENTO_LICENCIA_VENCIDA,
  venceEn: '2027-12-31',
  actualizadoEn: '2026-01-03T00:00:00.000Z'
};

export const DOCUMENTO_SEGURO: DocumentoConductor = {
  id: '00000000-0000-4000-8000-000000000321',
  conductorId: PERFIL_PENDIENTE.id,
  vehiculoId: VEHICULO_HABILITADO.id,
  tipo: 'seguro',
  referencia: 'SEG-001',
  venceEn: '2027-12-31',
  actualizadoEn: '2026-01-02T00:00:00.000Z'
};

export const DOCUMENTO_CEDULA: DocumentoConductor = {
  id: '00000000-0000-4000-8000-000000000322',
  conductorId: PERFIL_PENDIENTE.id,
  vehiculoId: VEHICULO_HABILITADO.id,
  tipo: 'cedula',
  referencia: 'CED-001',
  venceEn: '2027-12-31',
  actualizadoEn: '2026-01-02T00:00:00.000Z'
};

export const REVISION_PENDIENTE: RevisionHabilitacion = {
  id: '00000000-0000-4000-8000-000000000330',
  conductorId: PERFIL_PENDIENTE.id,
  vehiculoId: null,
  actorId: '00000000-0000-4000-8000-000000000099',
  estadoAnterior: 'pendiente',
  estadoNuevo: 'pendiente',
  motivo: 'Documentación en revisión.',
  creadoEn: '2026-01-02T00:00:00.000Z'
};

export function respuestaPerfil(perfil: PerfilConductor): RespuestaPerfilConductor {
  return { usuario: USUARIO_CHOFER, perfil };
}

export type EstadoDocumento = components['schemas']['DocumentoConductor'];
