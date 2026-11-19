import type { components } from './tipos.generated.js';

export type Usuario = components['schemas']['Usuario'];
export type Rol = components['schemas']['Rol'];
export type EstadoUsuario = components['schemas']['EstadoUsuario'];
export type Tokens = components['schemas']['Tokens'];
export type Sesion = components['schemas']['Sesion'];
export type CredencialesInicioSesion = components['schemas']['Login'];
export type CuerpoRefresco = components['schemas']['Refresco'];
export type RespuestaError = components['schemas']['Error'];
export type DetalleError = NonNullable<NonNullable<RespuestaError['error']['detalles']>[number]>;
