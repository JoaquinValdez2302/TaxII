import type { CanalComunicacion, DireccionTipo, TipoVehiculo } from './tipos.js';

/** Debe coincidir con `MAXIMO_DIRECCIONES` del dominio de clientes. */
export const MAXIMO_DIRECCIONES_CLIENTE = 20;

export const TIPOS_DIRECCION = [
  'origen',
  'destino',
  'ambos'
] as const satisfies readonly DireccionTipo[];
export const TIPOS_VEHICULO = [
  'auto',
  'moto',
  'cualquiera'
] as const satisfies readonly TipoVehiculo[];
export const CANALES_COMUNICACION = [
  'email',
  'push',
  'sms'
] as const satisfies readonly CanalComunicacion[];

export const ETIQUETAS_TIPO_DIRECCION: Record<DireccionTipo, string> = {
  origen: 'Origen',
  destino: 'Destino',
  ambos: 'Origen y destino'
};

export const ETIQUETAS_TIPO_VEHICULO: Record<TipoVehiculo, string> = {
  auto: 'Auto',
  moto: 'Moto',
  cualquiera: 'Cualquiera'
};

export const ETIQUETAS_CANAL_COMUNICACION: Record<CanalComunicacion, string> = {
  email: 'Email',
  push: 'Notificación push',
  sms: 'SMS'
};
