import { QueryClient } from '@tanstack/svelte-query';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { formatearFecha } from '$lib/features/conductores/formato.js';
import type { CalificacionCliente } from '$lib/features/conductores/tipos.js';
import CalificacionesChoferHarness from './CalificacionesChoferHarness.svelte';
import { servidor } from './servidor.js';

const CONDUCTOR_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const PASAJERO_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const OTRO_PASAJERO_ID = 'cccccccc-3333-4333-8333-333333333333';
const VIAJE_ID = '11111111-1111-4111-8111-111111111111';
const OTRO_VIAJE_ID = '22222222-2222-4222-8222-222222222222';

/**
 * La fecha tal como la busca testing-library: con el formateador de la app, no con una copia,
 * y con los espacios normalizados.
 *
 * Intl separa la hora del «a. m.» con un espacio angosto de no separación (U+202F) en algunas
 * versiones de ICU y con un espacio normal en otras. testing-library normaliza el texto del DOM
 * pero compara contra el string del matcher tal cual, así que un matcher con U+202F nunca
 * encuentra al elemento. Como la versión de ICU depende del Node que corra los tests, sin esto
 * el test pasa en una máquina y falla en CI sin que nadie lo haya tocado.
 */
function fechaVisible(iso: string): string {
  return formatearFecha(iso).replace(/\s+/g, ' ');
}

function crearCalificacion(overrides: Partial<CalificacionCliente> = {}): CalificacionCliente {
  return {
    id: 'calificacion-1',
    conductorId: CONDUCTOR_ID,
    viajeId: VIAJE_ID,
    clienteUsuarioId: PASAJERO_ID,
    puntaje: 5,
    comentario: 'Muy amable',
    creadoEn: '2026-11-20T10:30:00.000Z',
    ...overrides
  };
}

const CALIFICACION = crearCalificacion();
const CALIFICACION_SIN_COMENTARIO = crearCalificacion({
  id: 'calificacion-2',
  viajeId: OTRO_VIAJE_ID,
  clienteUsuarioId: OTRO_PASAJERO_ID,
  puntaje: 3,
  comentario: null,
  creadoEn: '2026-11-21T09:00:00.000Z'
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
  render(CalificacionesChoferHarness, { props: { cliente: crearCliente() } });
}

describe('calificaciones registradas por el chofer', () => {
  it('muestra estrellas, comentario, fecha, pasajero y enlace al viaje', async () => {
    servidor.use(
      http.get('*/api/conductores/me/calificaciones', () =>
        HttpResponse.json({
          calificaciones: [CALIFICACION, CALIFICACION_SIN_COMENTARIO]
        })
      )
    );

    renderPagina();

    expect(screen.getByRole('heading', { name: 'Calificaciones' })).toBeInTheDocument();
    expect(await screen.findByText('Mostrando 2 calificaciones')).toBeInTheDocument();

    expect(screen.getByRole('img', { name: '5 de 5 estrellas' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '3 de 5 estrellas' })).toBeInTheDocument();
    expect(screen.getByText('5 de 5')).toBeInTheDocument();
    expect(screen.getByText('3 de 5')).toBeInTheDocument();

    expect(screen.getByText(/Muy amable/)).toBeInTheDocument();
    expect(screen.getByText('Sin comentario')).toBeInTheDocument();

    expect(screen.getByText(fechaVisible(CALIFICACION.creadoEn))).toBeVisible();
    expect(screen.getByText(fechaVisible(CALIFICACION_SIN_COMENTARIO.creadoEn))).toBeVisible();

    expect(screen.getByText('#aaaaaaaa')).toBeInTheDocument();
    expect(screen.getByText('#cccccccc')).toBeInTheDocument();
    expect(screen.queryByText(PASAJERO_ID)).not.toBeInTheDocument();
    expect(screen.queryByText(OTRO_PASAJERO_ID)).not.toBeInTheDocument();
    expect(screen.queryByText(CONDUCTOR_ID)).not.toBeInTheDocument();

    expect(screen.getByRole('link', { name: /Ver viaje #11111111/ })).toHaveAttribute(
      'href',
      `/chofer/viaje/${VIAJE_ID}`
    );
    expect(screen.getByRole('link', { name: /Ver viaje #22222222/ })).toHaveAttribute(
      'href',
      `/chofer/viaje/${OTRO_VIAJE_ID}`
    );
  });

  it('aclara que son calificaciones registradas a pasajeros y no recibidas', () => {
    servidor.use(
      http.get('*/api/conductores/me/calificaciones', () =>
        HttpResponse.json({ calificaciones: [] })
      )
    );

    renderPagina();

    expect(screen.getByText(/Calificaciones que registraste a pasajeros/)).toBeInTheDocument();
    expect(screen.getByText(/todavía no expone esa vista/)).toBeInTheDocument();
    expect(screen.queryByText(/calificaciones recibidas/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/promedio/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /calificaciones recibidas|tus calificaciones/i })
    ).not.toBeInTheDocument();
  });

  it('muestra el estado vacío cuando no registró calificaciones', async () => {
    servidor.use(
      http.get('*/api/conductores/me/calificaciones', () =>
        HttpResponse.json({ calificaciones: [] })
      )
    );

    renderPagina();

    expect(await screen.findByText('Todavía no registraste calificaciones')).toBeInTheDocument();
  });

  it('muestra error y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/conductores/me/calificaciones', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer las calificaciones.',
                requestId: 'req-calificaciones-chofer'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ calificaciones: [CALIFICACION] });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos cargar tus calificaciones')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer las calificaciones.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Muy amable', { exact: false })).toBeInTheDocument();
  });
});
