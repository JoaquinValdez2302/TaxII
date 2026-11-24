import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { VIAJE_ID, crearViaje } from './fixtures/despacho.js';
import { establecerRutaDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import ViajeActivoChoferHarness from './ViajeActivoChoferHarness.svelte';

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina() {
  return render(ViajeActivoChoferHarness, { props: { cliente: crearCliente() } });
}

function errorHttp(codigo: string, mensaje: string, estado: number) {
  return HttpResponse.json(
    { error: { codigo, mensaje, requestId: `req-${codigo}` } },
    { status: estado }
  );
}

describe('viaje activo del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    establecerRutaDePrueba('/chofer/viaje');
  });

  it('redirige al detalle cuando hay un viaje activo', async () => {
    servidor.use(
      http.get('*/api/viajes/me/activo', () =>
        HttpResponse.json({ viaje: crearViaje({ estado: 'en_curso' }) })
      )
    );

    renderPagina();

    expect(screen.getByText('Buscando tu viaje activo…')).toBeInTheDocument();
    await waitFor(() =>
      expect(goto).toHaveBeenCalledWith(`/chofer/viaje/${VIAJE_ID}`, { replaceState: true })
    );
    expect(goto).toHaveBeenCalledTimes(1);
  });

  it('muestra el vacío con accesos a ofertas y al panel cuando no hay viaje', async () => {
    renderPagina();

    expect(screen.getByText('Buscando tu viaje activo…')).toBeInTheDocument();
    expect(await screen.findByText('No tenés un viaje activo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver ofertas de viaje' })).toHaveAttribute(
      'href',
      '/chofer/ofertas'
    );
    expect(screen.getByRole('link', { name: 'Ir al panel' })).toHaveAttribute('href', '/chofer');
    expect(goto).not.toHaveBeenCalled();
  });

  it('muestra el error normalizado y reintenta la consulta', async () => {
    let llamadas = 0;
    servidor.use(
      http.get('*/api/viajes/me/activo', () => {
        llamadas += 1;
        if (llamadas === 1) {
          return errorHttp('ERROR_DEL_SERVIDOR', 'No pudimos consultar tu viaje activo.', 500);
        }
        return HttpResponse.json({ viaje: null });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos buscar tu viaje activo')).toBeInTheDocument();
    expect(screen.getByText('No pudimos consultar tu viaje activo.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-ERROR_DEL_SERVIDOR')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(llamadas).toBe(2));
    expect(await screen.findByText('No tenés un viaje activo')).toBeInTheDocument();
    expect(goto).not.toHaveBeenCalled();
  });
});
