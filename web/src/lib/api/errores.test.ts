import { describe, expect, it } from 'vitest';
import { analizarError, ErrorApi, esErrorApi } from './errores.js';

describe('normalización de errores de la API', () => {
  it('extrae codigo, mensaje, detalles y requestId del contrato', async () => {
    const respuesta = new Response(
      JSON.stringify({
        error: {
          codigo: 'DATOS_INVALIDOS',
          mensaje: 'La petición contiene datos inválidos.',
          detalles: [
            { campo: 'email', mensaje: 'Email inválido' },
            { campo: 'contrasena', mensaje: 'Contraseña requerida' }
          ],
          requestId: 'req-123'
        }
      }),
      {
        status: 400,
        headers: { 'content-type': 'application/json' }
      }
    );

    const error = await analizarError(respuesta);

    expect(esErrorApi(error)).toBe(true);
    expect(error).toBeInstanceOf(ErrorApi);
    expect(error.estado).toBe(400);
    expect(error.codigo).toBe('DATOS_INVALIDOS');
    expect(error.mensaje).toBe('La petición contiene datos inválidos.');
    expect(error.requestId).toBe('req-123');
    expect(error.erroresDeCampo()).toEqual({
      email: 'Email inválido',
      contrasena: 'Contraseña requerida'
    });
  });

  it('usa un mensaje de respaldo cuando el cuerpo no es JSON', async () => {
    const error = await analizarError(new Response('<html>falló</html>', { status: 500 }));

    expect(error.estado).toBe(500);
    expect(error.codigo).toBe('ERROR_DEL_SERVIDOR');
    expect(error.mensaje).toContain('servidor');
    expect(error.detalles).toEqual([]);
  });

  it('lee Retry-After en un 429', async () => {
    const error = await analizarError(
      new Response('', { status: 429, headers: { 'retry-after': '12' } })
    );

    expect(error.estado).toBe(429);
    expect(error.codigo).toBe('DEMASIADAS_SOLICITUDES');
    expect(error.reintentarDespues).toBe(12);
  });

  it('distingue un error de red', () => {
    const error = new ErrorApi({
      estado: 0,
      codigo: 'ERROR_DE_RED',
      mensaje: 'Sin conexión'
    });

    expect(error.esDeRed).toBe(true);
    expect(esErrorApi(error)).toBe(true);
    expect(esErrorApi(new Error('otro'))).toBe(false);
  });
});
