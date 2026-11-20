import { describe, expect, it } from 'vitest';
import {
  coordenadasValidas,
  mismoPunto,
  normalizarCoordenada,
  puntoDesdeCoordenadas,
  textoCoordenadas
} from './coordenadas.js';
import { esquemaRecorrido } from './esquemas.js';

describe('coordenadas del mapa', () => {
  it('normaliza números y textos, y descarta valores inválidos', () => {
    expect(normalizarCoordenada(' -34.6037 ')).toBe(-34.6037);
    expect(normalizarCoordenada(58)).toBe(58);
    expect(normalizarCoordenada('')).toBeNull();
    expect(normalizarCoordenada('no-es-numero')).toBeNull();
    expect(normalizarCoordenada(Number.NaN)).toBeNull();
  });

  it('valida los rangos geográficos', () => {
    expect(coordenadasValidas(-34.6037, -58.3816)).toBe(true);
    expect(coordenadasValidas(90, 180)).toBe(true);
    expect(coordenadasValidas(-90, -180)).toBe(true);
    expect(coordenadasValidas(91, 0)).toBe(false);
    expect(coordenadasValidas(0, 181)).toBe(false);
    expect(coordenadasValidas(Number.NaN, 0)).toBe(false);
  });

  it('detecta el mismo punto', () => {
    expect(
      mismoPunto(
        { latitud: -34.6037, longitud: -58.3816 },
        { latitud: -34.6037, longitud: -58.3816 }
      )
    ).toBe(true);
    expect(
      mismoPunto(
        { latitud: -34.6037, longitud: -58.3816 },
        { latitud: -34.6158, longitud: -58.4333 }
      )
    ).toBe(false);
  });

  it('convierte coordenadas de mapa al formato de los inputs', () => {
    expect(puntoDesdeCoordenadas(-34.603712345, -58.381612345)).toEqual({
      latitud: '-34.603712',
      longitud: '-58.381612'
    });
    expect(puntoDesdeCoordenadas(120, 0)).toBeNull();
    expect(puntoDesdeCoordenadas(0, 200)).toBeNull();
  });

  it('formatea el texto de lectura y deja Sin definir cuando falta un punto', () => {
    expect(textoCoordenadas('-34.6037', '-58.3816')).toBe('-34.60370, -58.38160');
    expect(textoCoordenadas('', '-58.3816')).toBe('Sin definir');
    expect(textoCoordenadas('999', '-58.3816')).toBe('Sin definir');
  });

  it('el esquema rechaza origen y destino en el mismo punto', () => {
    const punto = { latitud: '-34.6037', longitud: '-58.3816', direccion: '' };
    const resultado = esquemaRecorrido.safeParse({ origen: punto, destino: punto });

    expect(resultado.success).toBe(false);
    if (!resultado.success) {
      expect(resultado.error.issues[0]?.message).toBe('El destino debe ser distinto del origen.');
    }
  });
});
