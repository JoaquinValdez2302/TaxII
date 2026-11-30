import type { components } from '$lib/api/tipos.generated.js';

export type Posicion = components['schemas']['Posicion'];
export type DatosPosicion = components['schemas']['RegistroPosicion'];
export type RespuestaPosicion = components['schemas']['RespuestaPosicion'];

/**
 * `GET /ubicaciones/cercanos/conteo`. Está declarado a mano y no tomado de
 * `tipos.generated.ts` porque ese archivo se regenera con `npm run api:types` desde
 * `openapi.yaml`, donde el endpoint ya figura como `contarConductoresCercanos`. Una vez
 * regenerado, esto puede pasar a ser
 * `components['schemas']['RespuestaConteoCercanos']`.
 */
export interface ConteoCercanos {
  origen: { latitud: number; longitud: number };
  radio: number;
  cantidad: number;
  topeAlcanzado: boolean;
}

export interface FiltrosConteoCercanos {
  latitud: number;
  longitud: number;
  tipoVehiculo?: 'auto' | 'moto' | null;
  plazas?: number;
  accesible?: boolean;
}
