import { QueryClient } from '@tanstack/svelte-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERFIL_DISPONIBLE, PERFIL_PENDIENTE, respuestaPerfil } from './fixtures/conductores.js';
import { servidor } from './servidor.js';
import ChoferUbicacionHarness from './ChoferUbicacionHarness.svelte';

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function posicion404() {
  return HttpResponse.json(
    {
      error: {
        codigo: 'POSICION_NO_REGISTRADA',
        mensaje: 'El conductor no registró una ubicación vigente.',
        requestId: 'req-posicion'
      }
    },
    { status: 404 }
  );
}

function posicionGuardada(latitud = -34.6037, longitud = -58.3816) {
  return {
    conductorUsuarioId: '00000000-0000-4000-8000-000000000002',
    latitud,
    longitud,
    exactitudMetros: 10,
    rumbo: null,
    registradaEn: new Date().toISOString(),
    recibidaEn: new Date().toISOString()
  };
}

function renderUbicacion(intervaloMs?: number) {
  render(ChoferUbicacionHarness, { props: { cliente: crearCliente(), intervaloMs } });
}

describe('ubicación del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('no reporta ni muestra el formulario si el conductor está desconectado', async () => {
    vi.useFakeTimers();
    let puts = 0;
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_PENDIENTE))),
      http.get('*/api/ubicaciones/conductores/me', () => posicion404()),
      http.put('*/api/ubicaciones/conductores/me', () => {
        puts += 1;
        return HttpResponse.json({ posicion: posicionGuardada() });
      })
    );

    renderUbicacion();
    await vi.advanceTimersByTimeAsync(50);

    expect(screen.getByText(/No estás conectado/)).toBeInTheDocument();
    // Desconectado no hay formulario de reporte: ni mapa ni botón de envío.
    expect(screen.queryByRole('button', { name: 'Enviar ubicación' })).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(puts).toBe(0);
  });

  /**
   * El punto se elige en el mapa. Este suite no mockea Leaflet, así que el mapa se monta de
   * verdad —funciona en jsdom— y no hay campos de coordenadas que completar. Para fijar la
   * posición se usa el botón de ubicación simulada, que es un camino de usuario real y pasa por
   * el mismo envío. Lo que este test cuida no es cómo se eligió el punto, sino que el reporte se
   * repita y se detenga al salir.
   */
  it('repite el reporte cada 5 s y limpia el intervalo al desmontar', async () => {
    vi.useFakeTimers();
    const cuerpos: unknown[] = [];
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_DISPONIBLE))),
      http.get('*/api/ubicaciones/conductores/me', () => posicion404()),
      http.put('*/api/ubicaciones/conductores/me', async ({ request }) => {
        cuerpos.push(await request.json());
        return HttpResponse.json({ posicion: posicionGuardada() });
      })
    );

    const { unmount } = render(ChoferUbicacionHarness, {
      props: { cliente: crearCliente(), intervaloMs: 5000 }
    });
    await vi.advanceTimersByTimeAsync(50);

    await fireEvent.click(
      screen.getByRole('button', { name: 'Usar ubicación simulada (CABA)' })
    );

    await vi.advanceTimersByTimeAsync(50);
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]).toEqual({
      latitud: -34.6037,
      longitud: -58.3816,
      exactitudMetros: 25
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(cuerpos).toHaveLength(2);

    unmount();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(cuerpos).toHaveLength(2);
  });

  it('usa la posición simulada de CABA y muestra la confirmación', async () => {
    const cuerpos: unknown[] = [];
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_DISPONIBLE))),
      http.get('*/api/ubicaciones/conductores/me', () => posicion404()),
      http.put('*/api/ubicaciones/conductores/me', async ({ request }) => {
        cuerpos.push(await request.json());
        return HttpResponse.json({ posicion: posicionGuardada() });
      })
    );

    renderUbicacion(60_000);

    fireEvent.click(await screen.findByRole('button', { name: 'Usar ubicación simulada (CABA)' }));

    await waitFor(() => expect(cuerpos).toHaveLength(1));
    expect(cuerpos[0]).toEqual({
      latitud: -34.6037,
      longitud: -58.3816,
      exactitudMetros: 25
    });
    expect(await screen.findByText(/Ubicación aceptada por el servidor/)).toBeInTheDocument();
  });

  it('toma la ubicación del navegador y la envía', async () => {
    const descriptorOriginal = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    const getCurrentPosition = vi.fn((exito: PositionCallback) => {
      exito({
        coords: {
          latitude: -34.58,
          longitude: -58.42,
          accuracy: 12,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({})
        },
        timestamp: Date.now(),
        toJSON: () => ({})
      } as GeolocationPosition);
    });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition }
    });

    try {
      const cuerpos: unknown[] = [];
      servidor.use(
        http.get('*/api/conductores/me', () =>
          HttpResponse.json(respuestaPerfil(PERFIL_DISPONIBLE))
        ),
        http.get('*/api/ubicaciones/conductores/me', () => posicion404()),
        http.put('*/api/ubicaciones/conductores/me', async ({ request }) => {
          cuerpos.push(await request.json());
          return HttpResponse.json({ posicion: posicionGuardada() });
        })
      );

      renderUbicacion(60_000);
      fireEvent.click(await screen.findByRole('button', { name: 'Usar mi ubicación' }));

      await waitFor(() => expect(cuerpos).toHaveLength(1));
      expect(cuerpos[0]).toEqual({
        latitud: -34.58,
        longitud: -58.42,
        exactitudMetros: 12
      });
    } finally {
      if (descriptorOriginal) {
        Object.defineProperty(navigator, 'geolocation', descriptorOriginal);
      } else {
        Reflect.deleteProperty(navigator, 'geolocation');
      }
    }
  });

  it('muestra un mensaje claro si el navegador rechaza el permiso de ubicación', async () => {
    const descriptorOriginal = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((_exito: PositionCallback, fallo?: PositionErrorCallback) => {
          fallo?.({
            code: 1,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
            message: 'denegado'
          } as GeolocationPositionError);
        })
      }
    });

    try {
      servidor.use(
        http.get('*/api/conductores/me', () =>
          HttpResponse.json(respuestaPerfil(PERFIL_DISPONIBLE))
        ),
        http.get('*/api/ubicaciones/conductores/me', () => posicion404())
      );

      renderUbicacion(60_000);
      fireEvent.click(await screen.findByRole('button', { name: 'Usar mi ubicación' }));

      expect(
        await screen.findByText(/El navegador rechazó el permiso de ubicación/)
      ).toBeInTheDocument();
    } finally {
      if (descriptorOriginal) {
        Object.defineProperty(navigator, 'geolocation', descriptorOriginal);
      } else {
        Reflect.deleteProperty(navigator, 'geolocation');
      }
    }
  });
});
