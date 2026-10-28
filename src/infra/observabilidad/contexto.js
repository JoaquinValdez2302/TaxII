import { AsyncLocalStorage } from 'node:async_hooks';

export const almacenContexto = new AsyncLocalStorage();

export function obtenerContexto() {
  return almacenContexto.getStore() ?? {};
}

export function obtenerRequestId() {
  return obtenerContexto().requestId;
}
