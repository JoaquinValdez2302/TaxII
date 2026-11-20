import { http, HttpResponse } from 'msw';

/**
 * Handlers base de MSW para tests que necesiten simular el backend.
 * Cada suite puede agregar los suyos con `servidor.use(...)`.
 */
export const handlers = [
  http.get('*/api/viajes/me/activo', () => HttpResponse.json({ viaje: null })),
  http.post('*/api/auth/login', async ({ request }) => {
    const cuerpo = (await request.json()) as { email?: string; contrasena?: string };
    if (!cuerpo.email || !cuerpo.contrasena) {
      return HttpResponse.json(
        {
          error: {
            codigo: 'DATOS_INVALIDOS',
            mensaje: 'La petición contiene datos inválidos.',
            requestId: 'prueba-400'
          }
        },
        { status: 400 }
      );
    }

    return HttpResponse.json({
      usuario: {
        id: '00000000-0000-4000-8000-000000000001',
        email: cuerpo.email,
        nombre: 'Persona de Prueba',
        rol: 'pasajero',
        estado: 'activo',
        creadoEn: '2026-01-01T00:00:00.000Z'
      },
      tokens: {
        tipo: 'Bearer',
        acceso: 'acceso-de-prueba',
        refresco: 'refresco-de-prueba',
        expiraEnAcceso: '2026-01-01T00:15:00.000Z',
        expiraEnRefresco: '2026-01-31T00:00:00.000Z'
      }
    });
  })
];
