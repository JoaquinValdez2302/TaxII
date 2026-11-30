import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/svelte';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { clienteConsultas } from '$lib/query/cliente.js';
import { restablecerEstadoDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor';

/**
 * Leaflet, roto a propósito y para todos los archivos.
 *
 * Leaflet funciona en jsdom —es DOM puro y las tiles son `<img>`—, así que sin este mock el mapa
 * se monta de verdad y no hay forma práctica de fijar un punto desde un test de unidad: un clic
 * sobre el mapa es un evento de Leaflet, no del DOM, y su traducción depende del tamaño del
 * contenedor, que en jsdom es cero. Con el mapa roto, los componentes caen en su camino
 * degradado y exponen los campos de coordenadas.
 *
 * Está acá y no en cada archivo por el `isolate: false` de `vitest.config.ts`: con los módulos
 * compartidos entre archivos de un mismo worker, un mock por archivo haría que ver el mapa roto
 * o entero dependiera del orden de ejecución. Una sola decisión global, igual para todos.
 *
 * Lo que queda sin cubrir —marcar un punto tocando el mapa— está anotado como brecha en
 * `web/README.md`.
 */
vi.mock('leaflet', () => ({ default: {} }));

beforeAll(() => {
  servidor.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  servidor.resetHandlers();
  clienteConsultas.clear();
  window.sessionStorage.clear();
  restablecerEstadoDePrueba();
});

afterAll(() => {
  servidor.close();
});
