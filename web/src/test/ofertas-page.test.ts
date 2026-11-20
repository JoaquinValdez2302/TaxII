import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { PERFIL_DISPONIBLE, respuestaPerfil } from './fixtures/conductores.js';
import {
  OFERTA_ID,
  SOLICITUD,
  SOLICITUD_ID,
  VIAJE_ID,
  crearOferta,
  crearViaje
} from './fixtures/despacho.js';
import { servidor } from './servidor.js';
import ChoferOfertasHarness from './ChoferOfertasHarness.svelte';

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderOfertas(): void {
  render(ChoferOfertasHarness, {
    props: { cliente: crearCliente(), intervaloMs: 60_000 }
  });
}

function handlerPerfil() {
  return http.get('*/api/conductores/me', () =>
    HttpResponse.json(respuestaPerfil(PERFIL_DISPONIBLE))
  );
}

describe('ofertas del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra el estado de carga y el vacío sin ofertas', async () => {
    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () => HttpResponse.json({ ofertas: [] }))
    );

    renderOfertas();

    expect(screen.getByText('Buscando ofertas…')).toBeInTheDocument();
    expect(await screen.findByText('No tenés ofertas por ahora')).toBeInTheDocument();
  });

  it('muestra un error de carga con opción de reintentar', async () => {
    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'No pudimos listar las ofertas.',
              requestId: 'req-ofertas'
            }
          },
          { status: 500 }
        )
      )
    );

    renderOfertas();

    expect(await screen.findByText('No pudimos cargar tus ofertas')).toBeInTheDocument();
    expect(screen.getByText('No pudimos listar las ofertas.')).toBeInTheDocument();
  });

  it('deshabilita las acciones de una oferta vencida', async () => {
    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () =>
        HttpResponse.json({
          ofertas: [
            crearOferta({
              venceEn: new Date(Date.now() - 5000).toISOString()
            })
          ]
        })
      )
    );

    renderOfertas();

    expect(await screen.findByText('Vencida')).toBeInTheDocument();
    const item = screen.getByRole('listitem');
    expect(within(item).getByRole('button', { name: 'Aceptar' })).toBeDisabled();
    expect(within(item).getByRole('button', { name: 'Rechazar' })).toBeDisabled();
  });

  it('acepta con Idempotency-Key, crea el viaje y navega al viaje activo', async () => {
    const oferta = crearOferta();
    let ofertasLlamadas = 0;
    const cuerpos: unknown[] = [];
    let claveRespuesta: string | null = null;
    let claveViaje: string | null = null;
    let cuerpoViaje: unknown = null;

    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () => {
        ofertasLlamadas += 1;
        return HttpResponse.json({ ofertas: ofertasLlamadas === 1 ? [oferta] : [] });
      }),
      http.post('*/api/despacho/ofertas/:ofertaId/respuesta', async ({ request }) => {
        claveRespuesta = request.headers.get('Idempotency-Key');
        cuerpos.push(await request.json());
        return HttpResponse.json({
          oferta: { ...oferta, estado: 'aceptada' },
          solicitud: SOLICITUD
        });
      }),
      http.post('*/api/viajes', async ({ request }) => {
        claveViaje = request.headers.get('Idempotency-Key');
        cuerpoViaje = await request.json();
        return HttpResponse.json({ viaje: crearViaje(), reutilizado: false }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderOfertas();

    const item = await screen.findByRole('listitem');
    expect(within(item).getByText('850 m')).toBeInTheDocument();
    expect(within(item).getByText('3 min')).toBeInTheDocument();
    expect(screen.queryByText(/cliente@ejemplo|Juan Pérez/i)).not.toBeInTheDocument();

    await usuario.click(within(item).getByRole('button', { name: 'Aceptar' }));

    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/chofer/viaje/${VIAJE_ID}`));
    expect(cuerpos).toEqual([{ decision: 'aceptada' }]);
    expect(cuerpoViaje).toEqual({ solicitudId: SOLICITUD_ID });
    expect(claveRespuesta).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(claveViaje).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('muestra los conflictos de aceptación y refresca las ofertas', async () => {
    const oferta = crearOferta();
    let ofertasLlamadas = 0;

    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () => {
        ofertasLlamadas += 1;
        return HttpResponse.json({ ofertas: [oferta] });
      }),
      http.post('*/api/despacho/ofertas/:ofertaId/respuesta', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'SOLICITUD_NO_DISPONIBLE',
              mensaje: 'La solicitud ya fue asignada a otro conductor o fue cancelada.',
              requestId: 'req-conflicto'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderOfertas();

    const item = await screen.findByRole('listitem');
    await usuario.click(within(item).getByRole('button', { name: 'Aceptar' }));

    expect(
      await screen.findByText(
        'La solicitud ya fue asignada a otro conductor o fue cancelada. Actualizamos la lista.'
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(ofertasLlamadas).toBeGreaterThanOrEqual(2));
  });

  it('rechaza la oferta y refresca la lista', async () => {
    const oferta = crearOferta();
    let ofertasLlamadas = 0;
    let cuerpo: unknown = null;

    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () => {
        ofertasLlamadas += 1;
        return HttpResponse.json({ ofertas: ofertasLlamadas === 1 ? [oferta] : [] });
      }),
      http.post('*/api/despacho/ofertas/:ofertaId/respuesta', async ({ request }) => {
        cuerpo = await request.json();
        expect(request.headers.get('Idempotency-Key')).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        return HttpResponse.json({
          oferta: { ...oferta, estado: 'rechazada' },
          solicitud: null
        });
      })
    );

    const usuario = userEvent.setup();
    renderOfertas();

    const item = await screen.findByRole('listitem');
    await usuario.click(within(item).getByRole('button', { name: 'Rechazar' }));

    expect(
      await screen.findByText('Rechazaste la oferta. La búsqueda continúa para el pasajero.')
    ).toBeInTheDocument();
    expect(cuerpo).toEqual({ decision: 'rechazada' });
    await waitFor(() => expect(ofertasLlamadas).toBeGreaterThanOrEqual(2));
  });

  it('si falla la apertura del viaje, reintenta sin volver a aceptar la oferta', async () => {
    const oferta = crearOferta();
    let respuestasAceptar = 0;
    let creacionesViaje = 0;

    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () =>
        HttpResponse.json({ ofertas: respuestasAceptar === 0 ? [oferta] : [] })
      ),
      http.post('*/api/despacho/ofertas/:ofertaId/respuesta', () => {
        respuestasAceptar += 1;
        return HttpResponse.json({
          oferta: { ...oferta, estado: 'aceptada' },
          solicitud: SOLICITUD
        });
      }),
      http.post('*/api/viajes', () => {
        creacionesViaje += 1;
        if (creacionesViaje === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos abrir el viaje.',
                requestId: 'req-viaje'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ viaje: crearViaje(), reutilizado: true });
      })
    );

    const usuario = userEvent.setup();
    renderOfertas();

    const item = await screen.findByRole('listitem');
    await usuario.click(within(item).getByRole('button', { name: 'Aceptar' }));

    expect(
      await screen.findByText(/La oferta ya fue aceptada y la solicitud quedó asignada/)
    ).toBeInTheDocument();
    expect(creacionesViaje).toBe(1);
    expect(respuestasAceptar).toBe(1);

    await usuario.click(screen.getByRole('button', { name: 'Reintentar abrir el viaje' }));

    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/chofer/viaje/${VIAJE_ID}`));
    expect(creacionesViaje).toBe(2);
    expect(respuestasAceptar).toBe(1);
  });

  it('no inventa datos del pasajero en la tarjeta de oferta', async () => {
    servidor.use(
      handlerPerfil(),
      http.get('*/api/despacho/ofertas/me', () => {
        expect(OFERTA_ID).toBeTruthy();
        return HttpResponse.json({ ofertas: [crearOferta()] });
      })
    );

    renderOfertas();
    const item = await screen.findByRole('listitem');

    expect(within(item).queryByText(/nombre|email|teléfono|cliente/i)).not.toBeInTheDocument();
  });
});
