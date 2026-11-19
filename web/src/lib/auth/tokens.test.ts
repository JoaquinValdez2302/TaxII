import type { Tokens } from '$lib/api/tipos.js';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  establecerTokens,
  hayTokenRefresco,
  limpiarTokens,
  obtenerTokenAcceso,
  obtenerTokenRefresco,
  reiniciarTokensParaPruebas
} from './tokens.js';

const TOKENS: Tokens = {
  tipo: 'Bearer',
  acceso: 'acceso-en-memoria',
  refresco: 'refresco-opaco',
  expiraEnAcceso: '2026-01-01T00:15:00.000Z',
  expiraEnRefresco: '2026-01-31T00:00:00.000Z'
};

describe('almacenamiento de tokens', () => {
  beforeEach(() => {
    reiniciarTokensParaPruebas();
    window.sessionStorage.clear();
  });

  it('guarda el acceso en memoria y el refresco en sessionStorage', () => {
    establecerTokens(TOKENS);

    expect(obtenerTokenAcceso()).toBe('acceso-en-memoria');
    expect(obtenerTokenRefresco()).toBe('refresco-opaco');
    expect(hayTokenRefresco()).toBe(true);
    expect(window.sessionStorage.getItem('taxii.refresco')).toBe('refresco-opaco');
    // El token de acceso nunca debe quedar persistido.
    expect(JSON.stringify(window.sessionStorage)).not.toContain('acceso-en-memoria');
  });

  it('limpia ambos almacenamientos', () => {
    establecerTokens(TOKENS);
    limpiarTokens();

    expect(obtenerTokenAcceso()).toBeNull();
    expect(obtenerTokenRefresco()).toBeNull();
    expect(hayTokenRefresco()).toBe(false);
    expect(window.sessionStorage.getItem('taxii.refresco')).toBeNull();
  });
});
