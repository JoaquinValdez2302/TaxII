import type { OfertaDespacho, SolicitudDespacho } from '$lib/features/despacho/tipos.js';
import type { Viaje } from '$lib/features/viajes/tipos.js';

export const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
export const CLIENTE_ID = '00000000-0000-4000-8000-000000000001';
export const VEHICULO_ID = '00000000-0000-4000-8000-000000000010';
export const SOLICITUD_ID = '00000000-0000-4000-8000-000000000401';
export const OFERTA_ID = '00000000-0000-4000-8000-000000000601';
export const VIAJE_ID = '00000000-0000-4000-8000-000000000501';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Origen 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Destino 200' };

export const SOLICITUD: SolicitudDespacho = {
  id: SOLICITUD_ID,
  clienteUsuarioId: CLIENTE_ID,
  origen: ORIGEN,
  destino: DESTINO,
  tipoVehiculo: 'auto',
  plazas: 1,
  accesible: false,
  estado: 'asignada',
  conductorUsuarioId: CONDUCTOR_ID,
  vehiculoId: VEHICULO_ID,
  estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
  buscaHasta: '2026-01-01T10:05:00.000Z',
  asignadaEn: '2026-01-01T10:01:00.000Z',
  creadoEn: '2026-01-01T10:00:00.000Z',
  actualizadoEn: '2026-01-01T10:01:00.000Z'
};

export function crearOferta(overrides: Partial<OfertaDespacho> = {}): OfertaDespacho {
  return {
    id: OFERTA_ID,
    solicitudId: SOLICITUD_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    vehiculoId: VEHICULO_ID,
    estado: 'ofrecida',
    distanciaMetros: 850,
    etaSegundos: 180,
    venceEn: new Date(Date.now() + 90_000).toISOString(),
    creadoEn: new Date().toISOString(),
    respondidaEn: null,
    ...overrides
  };
}

export function crearViaje(overrides: Partial<Viaje> = {}): Viaje {
  return {
    id: VIAJE_ID,
    solicitudId: SOLICITUD_ID,
    clienteUsuarioId: CLIENTE_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    vehiculoId: VEHICULO_ID,
    origen: ORIGEN,
    destino: DESTINO,
    estado: 'asignado',
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    recorrido: null,
    capacidadPasajeros: 4,
    codigoEmitido: false,
    inicioBloqueado: false,
    arribadoEn: null,
    iniciadoEn: null,
    finalizadoEn: null,
    canceladoEn: null,
    canceladoPor: null,
    motivoCancelacion: null,
    cargoCancelacion: null,
    creadoEn: '2026-01-01T10:01:00.000Z',
    actualizadoEn: '2026-01-01T10:01:00.000Z',
    ...overrides
  };
}
