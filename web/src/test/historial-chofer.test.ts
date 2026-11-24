import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { ViajeHistorial } from '$lib/features/conductores/tipos.js';
import HistorialChoferHarness from './HistorialChoferHarness.svelte';
import { servidor } from './servidor.js';

const PASAJERO_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const CONDUCTOR_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const VIAJE_ID = '11111111-1111-4111-8111-111111111111';
const VIAJE_PAGINA_2_ID = '22222222-2222-4222-8222-222222222222';

function crearViaje(overrides: Partial<ViajeHistorial> = {}): ViajeHistorial {
  return {
    id: VIAJE_ID,
    usuarioId: PASAJERO_ID,
    conductorId: CONDUCTOR_ID,
    estado: 'finalizado',
    origen: {
      latitud: -34.6037,
      longitud: -58.3816,
      direccion: 'Av. de Mayo 1370'
    },
    destino: {
      latitud: -34.5889,
      longitud: -58.393,
      direccion: 'Av. Córdoba 1200'
    },
    estimacion: { distanciaMetros: 3200, duracionSegundos: 720 },
    recorrido: { distanciaMetros: 3300, duracionSegundos: 760 },
    capacidadPasajeros: 4,
    creadoEn: '2026-11-20T10:00:00.000Z',
    finalizadoEn: '2026-11-20T10:20:00.000Z',
    ...overrides
  };
}

const VIAJE = crearViaje();
const VIAJE_PAGINA_2 = crearViaje({
  id: VIAJE_PAGINA_2_ID,
  estado: 'cancelado',
  origen: {
    latitud: -34.61,
    longitud: -58.4,
    direccion: 'Origen de la segunda página'
  },
  recorrido: null,
  finalizadoEn: null
});

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina(): void {
  render(HistorialChoferHarness, { props: { cliente: crearCliente() } });
}

function instalarHistorial(
  responder: (cursor: string | null) => {
    viajes: ViajeHistorial[];
    siguienteCursor: string | null;
  }
): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/conductores/me/viajes', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      return HttpResponse.json(responder(url.searchParams.get('cursor')));
    })
  );
  return pedidos;
}

describe('historial de viajes del chofer', () => {
  it('muestra el estado vacío cuando no hay viajes', async () => {
    instalarHistorial(() => ({ viajes: [], siguienteCursor: null }));

    renderPagina();

    expect(await screen.findByText('Todavía no tenés viajes como chofer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('carga la primera página, pagina con siguienteCursor y enlaza el viaje', async () => {
    const pedidos = instalarHistorial((cursor) =>
      cursor === '20'
        ? { viajes: [VIAJE_PAGINA_2], siguienteCursor: null }
        : { viajes: [VIAJE], siguienteCursor: '20' }
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(
      await screen.findByRole('heading', { name: /Av\. de Mayo 1370.*Av\. Córdoba 1200/ })
    ).toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 viaje')).toBeInTheDocument();
    expect(screen.getByText('Finalizado', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Creado')).toBeInTheDocument();
    expect(screen.getByText('Finalizado', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByText(/3\.2 km/)).toBeInTheDocument();
    expect(screen.getByText(/3\.3 km/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver viaje #11111111/ })).toHaveAttribute(
      'href',
      `/chofer/viaje/${VIAJE_ID}`
    );

    // El pasajero sólo se identifica por su id corto: el UUID completo no se muestra.
    expect(screen.getByText('#aaaaaaaa')).toBeInTheDocument();
    expect(screen.queryByText(PASAJERO_ID)).not.toBeInTheDocument();
    expect(screen.queryByText(CONDUCTOR_ID)).not.toBeInTheDocument();

    expect(pedidos[0]?.searchParams.get('limite')).toBe('20');
    expect(pedidos[0]?.searchParams.get('cursor')).toBeNull();

    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(
      await screen.findByRole('heading', { name: /Origen de la segunda página/ })
    ).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '20')).toBe(true);
    expect(screen.getByText('Mostrando 2 viajes')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    });
  });

  it('muestra los viajes sin recorrido real y sin finalización', async () => {
    instalarHistorial(() => ({ viajes: [VIAJE_PAGINA_2], siguienteCursor: null }));

    renderPagina();

    expect(await screen.findByText('Sin datos')).toBeInTheDocument();
    expect(screen.getByText('Sin finalizar')).toBeInTheDocument();
    expect(screen.getByText('Cancelado')).toBeInTheDocument();
  });

  it('muestra error y permite reintentar el historial', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/conductores/me/viajes', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer tu historial.',
                requestId: 'req-historial-chofer'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ viajes: [VIAJE], siguienteCursor: null });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos cargar tu historial de viajes')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer tu historial.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(
      await screen.findByRole('heading', { name: /Av\. de Mayo 1370.*Av\. Córdoba 1200/ })
    ).toBeInTheDocument();
  });

  it('explica que hace falta el perfil cuando el backend responde 404', async () => {
    servidor.use(
      http.get('*/api/conductores/me/viajes', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'CONDUCTOR_NO_ENCONTRADO',
              mensaje: 'El perfil de conductor no existe.',
              requestId: 'req-sin-perfil'
            }
          },
          { status: 404 }
        )
      )
    );

    renderPagina();

    expect(await screen.findByText('Necesitás tu perfil de conductor')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crear perfil' })).toHaveAttribute(
      'href',
      '/chofer/perfil'
    );
  });

  it('muestra un error de paginación y permite reintentar la página siguiente', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/conductores/me/viajes', ({ request }) => {
        peticiones += 1;
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (cursor === '20' && peticiones === 2) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos cargar la página siguiente.',
                requestId: 'req-pagina'
              }
            },
            { status: 500 }
          );
        }
        if (cursor === '20') {
          return HttpResponse.json({ viajes: [VIAJE_PAGINA_2], siguienteCursor: null });
        }
        return HttpResponse.json({ viajes: [VIAJE], siguienteCursor: '20' });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByRole('heading', { name: /Av\. de Mayo 1370/ });
    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText('No pudimos cargar más viajes.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(
      await screen.findByRole('heading', { name: /Origen de la segunda página/ })
    ).toBeInTheDocument();
  });
});
