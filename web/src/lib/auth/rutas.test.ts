import { describe, expect, it } from 'vitest';
import {
  destinoPostLogin,
  puedeAccederARuta,
  rolDeRuta,
  rutaInicioPorRol,
  rutaInternaSegura
} from './rutas.js';

describe('rutas por rol', () => {
  it.each([
    ['pasajero', '/pasajero'],
    ['chofer', '/chofer'],
    ['operador', '/operador'],
    ['administrador', '/admin']
  ] as const)('el rol %s inicia en %s', (rol, esperado) => {
    expect(rutaInicioPorRol(rol)).toBe(esperado);
  });

  it('detecta el rol dueño de una ruta, incluyendo subrutas y query', () => {
    expect(rolDeRuta('/pasajero')).toBe('pasajero');
    expect(rolDeRuta('/pasajero/historial?pagina=2')).toBe('pasajero');
    expect(rolDeRuta('/admin/conductores')).toBe('administrador');
    expect(rolDeRuta('/login')).toBeNull();
    expect(rolDeRuta('/')).toBeNull();
    expect(rolDeRuta('/pasajero-falso')).toBeNull();
  });

  it('valida el acceso por rol y las rutas internas', () => {
    expect(puedeAccederARuta('chofer', '/chofer')).toBe(true);
    expect(puedeAccederARuta('chofer', '/admin')).toBe(false);
    expect(puedeAccederARuta('chofer', '/login')).toBe(true);

    expect(rutaInternaSegura('/pasajero')).toBe('/pasajero');
    expect(rutaInternaSegura('//evil.example')).toBeNull();
    expect(rutaInternaSegura('https://evil.example')).toBeNull();
    expect(rutaInternaSegura(null)).toBeNull();
  });

  it('conserva un redirect sólo si pertenece al área del rol', () => {
    expect(destinoPostLogin('pasajero', '/pasajero/historial')).toBe('/pasajero/historial');
    expect(destinoPostLogin('pasajero', '/admin')).toBe('/pasajero');
    expect(destinoPostLogin('chofer', '/login')).toBe('/chofer');
    expect(destinoPostLogin('chofer', '//evil.example')).toBe('/chofer');
    expect(destinoPostLogin('administrador', null)).toBe('/admin');
  });
});
