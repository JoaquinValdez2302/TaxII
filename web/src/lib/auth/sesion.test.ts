import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Tokens } from '$lib/api/tipos.js';
import { clienteConsultas } from '$lib/query/cliente.js';
import { servidor } from '../../test/servidor';
import {
  cerrarSesion,
  iniciarSesion,
  limpiarSesion,
  reiniciarSesionParaPruebas,
  sesion
} from './sesion.svelte.js';
import { establecerTokens, obtenerTokenAcceso, obtenerTokenRefresco } from './tokens.js';

const TOKENS: Tokens = {
  tipo: 'Bearer',
  acceso: 'acceso-de-prueba',
  refresco: 'refresco-de-prueba',
  expiraEnAcceso: '2026-01-01T00:15:00.000Z',
  expiraEnRefresco: '2026-01-31T00:00:00.000Z'
};

describe('cierre y limpieza de sesión', () => {
  beforeEach(() => {
    reiniciarSesionParaPruebas();
    window.sessionStorage.clear();
  });

  it('cerrarSesion limpia tokens, usuario y caché de consultas', async () => {
    servidor.use(http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 204 })));
    establecerTokens(TOKENS);
    clienteConsultas.setQueryData(['prueba'], { valor: 1 });

    await cerrarSesion();

    expect(obtenerTokenAcceso()).toBeNull();
    expect(obtenerTokenRefresco()).toBeNull();
    expect(sesion.estaAutenticado).toBe(false);
    expect(clienteConsultas.getQueryCache().getAll()).toHaveLength(0);
  });

  it('limpia la sesión local aunque el logout del backend falle', async () => {
    servidor.use(
      http.post('*/api/auth/logout', () =>
        HttpResponse.json(
          { error: { codigo: 'ERROR_DEL_SERVIDOR', mensaje: 'Falló', requestId: 'req-500' } },
          { status: 500 }
        )
      )
    );
    establecerTokens(TOKENS);
    clienteConsultas.setQueryData(['prueba'], { valor: 1 });

    await cerrarSesion();

    expect(obtenerTokenAcceso()).toBeNull();
    expect(obtenerTokenRefresco()).toBeNull();
    expect(sesion.estaAutenticado).toBe(false);
    expect(clienteConsultas.getQueryCache().getAll()).toHaveLength(0);
  });

  it('limpiarSesion vacía la caché de consultas', () => {
    establecerTokens(TOKENS);
    clienteConsultas.setQueryData(['otra'], { valor: 2 });

    limpiarSesion();

    expect(obtenerTokenAcceso()).toBeNull();
    expect(clienteConsultas.getQueryCache().getAll()).toHaveLength(0);
  });

  it('iniciarSesion descarta la caché de una sesión anterior', async () => {
    servidor.use(
      http.post('*/api/auth/login', () =>
        HttpResponse.json({
          usuario: {
            id: 'usuario-1',
            email: 'pasajero@ejemplo.com',
            nombre: 'Pasajero',
            rol: 'pasajero',
            estado: 'activo',
            creadoEn: '2026-01-01T00:00:00.000Z'
          },
          tokens: TOKENS
        })
      )
    );
    clienteConsultas.setQueryData(['viajes', 'anteriores'], { dato: 'de otro usuario' });

    await iniciarSesion({ email: 'pasajero@ejemplo.com', contrasena: 'Segura123' });

    expect(sesion.estaAutenticado).toBe(true);
    expect(clienteConsultas.getQueryCache().getAll()).toHaveLength(0);
  });
});
