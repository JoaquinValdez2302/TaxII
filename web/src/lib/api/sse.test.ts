import { describe, expect, it } from 'vitest';
import { AnalizadorSse, parsearSse } from './sse.js';

describe('analizador de eventos SSE', () => {
  it('parsea id, event y data de un marco completo', () => {
    const marcos = parsearSse('id: 7\nevent: snapshot\ndata: {"estado":"asignado"}\n\n');

    expect(marcos).toEqual([{ id: '7', evento: 'snapshot', datos: '{"estado":"asignado"}' }]);
  });

  it('une líneas data y tolera CRLF', () => {
    const marcos = parsearSse('event: viaje\r\ndata: linea uno\r\ndata: linea dos\r\n\r\n');

    expect(marcos).toHaveLength(1);
    expect(marcos[0].evento).toBe('viaje');
    expect(marcos[0].datos).toBe('linea uno\nlinea dos');
  });

  it('ignora comentarios y marcos sin data', () => {
    const marcos = parsearSse(': latido\n\nevent: sin-datos\n\nid: 9\ndata: ok\n\n');

    expect(marcos).toEqual([{ id: '9', evento: 'message', datos: 'ok' }]);
  });

  it('funciona con fragmentos arbitrarios que cortan líneas', () => {
    const analizador = new AnalizadorSse();
    const recibidos = [
      ...analizador.empujar('id: 1\nev'),
      ...analizador.empujar('ent: inicio\ndata: {"a":'),
      ...analizador.empujar('1}\n\n')
    ];

    expect(recibidos).toEqual([{ id: '1', evento: 'inicio', datos: '{"a":1}' }]);
  });

  it('conserva el último id entre eventos', () => {
    const marcos = parsearSse('id: 4\ndata: uno\n\ndata: dos\n\n');

    expect(marcos).toEqual([
      { id: '4', evento: 'message', datos: 'uno' },
      { id: '4', evento: 'message', datos: 'dos' }
    ]);
  });

  it('despacha el último marco al finalizar sin línea en blanco', () => {
    const analizador = new AnalizadorSse();
    expect(analizador.empujar('event: fin\ndata: listo')).toEqual([]);
    expect(analizador.finalizar()).toEqual([{ id: undefined, evento: 'fin', datos: 'listo' }]);
  });
});
