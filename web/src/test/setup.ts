import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/svelte';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { clienteConsultas } from '$lib/query/cliente.js';
import { servidor } from './servidor';

beforeAll(() => {
  servidor.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  servidor.resetHandlers();
  clienteConsultas.clear();
  window.sessionStorage.clear();
});

afterAll(() => {
  servidor.close();
});
