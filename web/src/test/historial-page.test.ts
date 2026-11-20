import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CalificacionConductor,
  PuntoDespacho,
  ViajeHistorial
} from '$lib/features/clientes/tipos.js';
import { servidor } from './servidor.js';
import HistorialPageHarness from './HistorialPageHarness.svelte';

const USUARIO_ID = '00000000-0000-4000-8000-000000000001';
const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
const PERFIL_ID = '00000000-0000-4000-8000-000000000100';

const ORIGEN: PuntoDespacho = {
  latitud: -34.6037,
  longitud: -58.3816,
  direccion: 'Av. de Mayo 1370'
};

const DESTINO: PuntoDespacho = {
  latitud: -34.6158,
  longitud: -58.4333,
  direccion: 'Av. Corrientes 5000'
};

function crearViaje(
  id: string,
  estado: ViajeHistorial['estado'],
  etiquetaOrigen: string
): ViajeHistorial {
  const finalizado = estado === 'finalizado';
  return {
    id,
    usuarioId: USUARIO_ID,
    conductorId: CONDUCTOR_ID,
    estado,
    origen: { ...ORIGEN, direccion: etiquetaOrigen },
    destino: DESTINO,
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    recorrido: finalizado
      ? { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null }
      : null,
    capacidadPasajeros: 4,
    creadoEn: '2026-01-01T10:00:00.000Z',
    finalizadoEn: finalizado ? '2026-01-01T10:30:00.000Z' : null
  };
}

const VIAJE_FINALIZADO = crearViaje(
  '00000000-0000-4000-8000-000000000201',
  'finalizado',
  'Origen del viaje finalizado'
);
const VIAJE_EN_CURSO = crearViaje(
  '00000000-0000-4000-8000-000000000202',
  'en_curso',
  'Origen del viaje en curso'
);
const VIAJE_PAGINA_2 = crearViaje(
  '00000000-0000-4000-8000-000000000203',
  'cancelado',
  'Origen de la segunda página'
);

function crearCalificacion(
  viajeId: string,
  puntaje = 5,
  comentario: string | null = null
): CalificacionConductor {
  return {
    id: `calificacion-${viajeId}`,
    clienteId: PERFIL_ID,
    viajeId,
    conductorId: CONDUCTOR_ID,
    puntaje,
    comentario,
    creadoEn: '2026-01-01T11:00:00.000Z'
  };
}

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina(cliente: QueryClient): void {
  render(HistorialPageHarness, { props: { cliente } });
}

function instalarHistorial(
  responder: (cursor: string | null) => { viajes: ViajeHistorial[]; siguienteCursor: string | null }
): void {
  servidor.use(
    http.get('*/api/clientes/me/viajes', ({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor');
      return HttpResponse.json(responder(cursor));
    })
  );
}

describe('historial de viajes del pasajero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra el estado vacío cuando no hay viajes', async () => {
    instalarHistorial(() => ({ viajes: [], siguienteCursor: null }));
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    renderPagina(crearCliente());

    expect(await screen.findByText('Todavía no tenés viajes')).toBeInTheDocument();
  });

  it('carga más páginas usando siguienteCursor', async () => {
    const cursores: (string | null)[] = [];
    instalarHistorial((cursor) => {
      cursores.push(cursor);
      if (cursor === '20') {
        return { viajes: [VIAJE_PAGINA_2], siguienteCursor: null };
      }
      return { viajes: [VIAJE_FINALIZADO], siguienteCursor: '20' };
    });
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    expect(
      await screen.findByRole('heading', { name: /Origen del viaje finalizado/ })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cargar más' })).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(
      await screen.findByRole('heading', { name: /Origen de la segunda página/ })
    ).toBeInTheDocument();
    expect(cursores).toContain('20');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    });
  });

  it('permite calificar un viaje finalizado con payload e idempotencia', async () => {
    instalarHistorial(() => ({ viajes: [VIAJE_FINALIZADO], siguienteCursor: null }));
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    const calificacion = crearCalificacion(VIAJE_FINALIZADO.id, 5, 'Excelente viaje');

    servidor.use(
      http.post('*/api/clientes/me/calificaciones', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ calificacion }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    await usuario.click(await screen.findByRole('button', { name: 'Calificar viaje' }));
    await usuario.click(screen.getByRole('button', { name: '5 estrellas' }));
    await usuario.type(screen.getByLabelText('Comentario (opcional)'), 'Excelente viaje');
    await usuario.click(screen.getByRole('button', { name: 'Enviar calificación' }));

    expect(await screen.findByText('Calificación enviada correctamente.')).toBeInTheDocument();
    expect(cuerpoRecibido).toEqual({
      viajeId: VIAJE_FINALIZADO.id,
      puntaje: 5,
      comentario: 'Excelente viaje'
    });
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(await screen.findByText('Tu calificación:')).toBeInTheDocument();
    expect(screen.getByText('(5/5)')).toBeInTheDocument();
  });

  it('muestra el 409 de calificación duplicada', async () => {
    instalarHistorial(() => ({ viajes: [VIAJE_FINALIZADO], siguienteCursor: null }));
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] })),
      http.post('*/api/clientes/me/calificaciones', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'CALIFICACION_DUPLICADA',
              mensaje: 'El viaje ya fue calificado por este cliente.',
              requestId: 'req-duplicada'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    await usuario.click(await screen.findByRole('button', { name: 'Calificar viaje' }));
    await usuario.click(screen.getByRole('button', { name: '4 estrellas' }));
    await usuario.click(screen.getByRole('button', { name: 'Enviar calificación' }));

    expect(
      await screen.findByText('El viaje ya fue calificado por este cliente.')
    ).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Calificar viaje' })).toBeInTheDocument();
  });

  it('no ofrece calificar viajes que no están finalizados', async () => {
    instalarHistorial(() => ({ viajes: [VIAJE_EN_CURSO], siguienteCursor: null }));
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    renderPagina(crearCliente());

    await screen.findByRole('heading', { name: /Origen del viaje en curso/ });
    expect(screen.queryByRole('button', { name: 'Calificar viaje' })).not.toBeInTheDocument();
  });

  it('muestra la calificación existente sin ofrecer calificar de nuevo', async () => {
    instalarHistorial(() => ({ viajes: [VIAJE_FINALIZADO], siguienteCursor: null }));
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () =>
        HttpResponse.json({
          calificaciones: [crearCalificacion(VIAJE_FINALIZADO.id, 4, 'Muy bien')]
        })
      )
    );

    const cliente = crearCliente();
    renderPagina(cliente);

    expect(await screen.findByText('Tu calificación:')).toBeInTheDocument();
    expect(screen.getByText('(4/5)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Calificar viaje' })).not.toBeInTheDocument();
  });

  it('muestra error y permite reintentar el historial', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/clientes/me/viajes', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer el historial.',
                requestId: 'req-historial'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({
          viajes: [VIAJE_FINALIZADO],
          siguienteCursor: null
        });
      }),
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    expect(await screen.findByText('No pudimos cargar tu historial')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer el historial.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(
      await screen.findByRole('heading', { name: /Origen del viaje finalizado/ })
    ).toBeInTheDocument();
  });
});
