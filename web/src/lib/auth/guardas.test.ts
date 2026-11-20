import { describe, expect, it } from 'vitest';
import { esErrorNoAutenticado, evaluarAccesoApp, rutaLoginConDestino } from './guardas.js';
import { ErrorApi } from '$lib/api/errores.js';

describe('guardia de acceso al área autenticada', () => {
  it('espera mientras la sesión no está inicializada', () => {
    expect(
      evaluarAccesoApp({
        inicializada: false,
        autenticado: false,
        rol: null,
        rutaActual: '/pasajero'
      })
    ).toEqual({ tipo: 'esperar' });
  });

  it('manda al login con el destino codificado si no hay sesión', () => {
    expect(
      evaluarAccesoApp({
        inicializada: true,
        autenticado: false,
        rol: null,
        rutaActual: '/pasajero?tab=viajes'
      })
    ).toEqual({
      tipo: 'login',
      redirigir: '/login?redirigir=%2Fpasajero%3Ftab%3Dviajes'
    });
  });

  it('redirige al inicio propio si el rol no corresponde a la ruta', () => {
    expect(
      evaluarAccesoApp({
        inicializada: true,
        autenticado: true,
        rol: 'pasajero',
        rutaActual: '/admin/conductores'
      })
    ).toEqual({ tipo: 'redirigir', ruta: '/pasajero' });
  });

  it('permite el acceso cuando el rol coincide', () => {
    expect(
      evaluarAccesoApp({
        inicializada: true,
        autenticado: true,
        rol: 'chofer',
        rutaActual: '/chofer'
      })
    ).toEqual({ tipo: 'permitido' });
  });

  it('construye el login con destino de forma segura', () => {
    expect(rutaLoginConDestino('/chofer?x=1')).toBe('/login?redirigir=%2Fchofer%3Fx%3D1');
    expect(rutaLoginConDestino('')).toBe('/login?redirigir=%2F');
  });

  it('reconoce sólo los 401 como sesión no autenticada', () => {
    expect(
      esErrorNoAutenticado(
        new ErrorApi({ estado: 401, codigo: 'NO_AUTENTICADO', mensaje: 'Sesión vencida' })
      )
    ).toBe(true);
    expect(
      esErrorNoAutenticado(
        new ErrorApi({ estado: 403, codigo: 'SIN_PERMISO', mensaje: 'Sin permiso' })
      )
    ).toBe(false);
    expect(esErrorNoAutenticado(new Error('otro'))).toBe(false);
  });
});
