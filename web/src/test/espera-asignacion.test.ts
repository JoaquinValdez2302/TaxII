import { QueryClient } from '@tanstack/svelte-query';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viaje } from '$lib/features/viajes/tipos.js';
import type { SolicitudDespacho } from '$lib/features/despacho/tipos.js';
import { servidor } from './servidor.js';
import EsperaAsignacionHarness from './EsperaAsignacionHarness.svelte';

const CLIENTE_ID = '00000000-0000-4000-8000-000000000001';
const SOLICITUD_ID = '00000000-0000-4000-8000-000000000401';
const VIAJE_ID = '00000000-0000-4000-8000-000000000501';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' };

function crearSolicitud(estado: SolicitudDespacho['estado']): SolicitudDespacho {
  return {
    id: SOLICITUD_ID,
    clienteUsuarioId: CLIENTE_ID,
    reservaId: null,
    origen: ORIGEN,
    destino: DESTINO,
    tipoVehiculo: null,
    plazas: 1,
    accesible: false,
    estado,
    conductorUsuarioId: estado === 'asignada' ? '00000000-0000-4000-8000-000000000002' : null,
    vehiculoId: estado === 'asignada' ? '00000000-0000-4000-8000-000000000010' : null,
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    buscaHasta: '2026-01-01T10:05:00.000Z',
    asignadaEn: estado === 'asignada' ? '2026-01-01T10:01:00.000Z' : null,
    cerradaEn: estado === 'buscando' || estado === 'asignada' ? null : '2026-01-01T10:02:00.000Z',
    motivoCierre: estado === 'cancelada' ? 'Cambié de planes' : null,
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:00:00.000Z'
  };
}

const VIAJE: Viaje = {
  id: VIAJE_ID,
  solicitudId: SOLICITUD_ID,
  clienteUsuarioId: CLIENTE_ID,
  conductorUsuarioId: '00000000-0000-4000-8000-000000000002',
  vehiculoId: '00000000-0000-4000-8000-000000000010',
  origen: ORIGEN,
  destino: DESTINO,
  estado: 'asignado',
  estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
  recorrido: null,
  capacidadPasajeros: 4,
  codigoEmitido: false,
  inicioBloqueado: false,
  arribadoEn: null,
  iniciadoEn: null,
  finalizadoEn: null,
  canceladoEn: null,
  canceladoPor: null,
  motivoCancelacion: null,
  cargoCancelacion: null,
  creadoEn: '2026-01-01T10:01:00.000Z',
  actualizadoEn: '2026-01-01T10:01:00.000Z'
};

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

describe('espera de asignación', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pasa de buscando a asignada y muestra el viaje activo', async () => {
    let peticiones = 0;
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () => {
        peticiones += 1;
        return HttpResponse.json({
          solicitud: crearSolicitud(peticiones === 1 ? 'buscando' : 'asignada')
        });
      }),
      http.get('*/api/viajes/me/activo', () => HttpResponse.json({ viaje: VIAJE }))
    );

    render(EsperaAsignacionHarness, {
      props: {
        cliente: crearCliente(),
        solicitudId: SOLICITUD_ID,
        intervaloMs: 50
      }
    });

    expect(await screen.findByText('Buscando un conductor…')).toBeInTheDocument();
    const enlace = await screen.findByRole(
      'link',
      { name: 'Ir al viaje activo' },
      { timeout: 3_000 }
    );

    expect(enlace).toHaveAttribute('href', `/pasajero/viaje/${VIAJE_ID}`);
    expect(peticiones).toBeGreaterThanOrEqual(2);
  });

  it('muestra el estado sin conductores y permite reiniciar', async () => {
    const reiniciar = vi.fn();
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('sin_conductores') })
      )
    );

    const usuario = userEvent.setup();
    render(EsperaAsignacionHarness, {
      props: {
        cliente: crearCliente(),
        solicitudId: SOLICITUD_ID,
        onReiniciar: reiniciar
      }
    });

    expect(await screen.findByText('No encontramos conductores disponibles.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Pedir otro viaje' }));
    expect(reiniciar).toHaveBeenCalled();
  });

  it('muestra el viaje finalizado y permite reiniciar', async () => {
    // `completada` la fija M6 al cerrar el viaje. Estaba fuera de las etiquetas y de la
    // condición de estado terminal, así que el pasajero terminaba su viaje y se quedaba sin
    // el botón para pedir otro.
    const reiniciar = vi.fn();
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('completada') })
      )
    );

    const usuario = userEvent.setup();
    render(EsperaAsignacionHarness, {
      props: {
        cliente: crearCliente(),
        solicitudId: SOLICITUD_ID,
        onReiniciar: reiniciar
      }
    });

    expect(await screen.findByText('El viaje terminó.')).toBeInTheDocument();
    expect(screen.getByText('Viaje finalizado')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Pedir otro viaje' }));
    expect(reiniciar).toHaveBeenCalled();
  });

  it('muestra el estado cancelado y permite reiniciar', async () => {
    const reiniciar = vi.fn();
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('cancelada') })
      )
    );

    const usuario = userEvent.setup();
    render(EsperaAsignacionHarness, {
      props: {
        cliente: crearCliente(),
        solicitudId: SOLICITUD_ID,
        onReiniciar: reiniciar
      }
    });

    expect(await screen.findByText('La solicitud fue cancelada.')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Cambié de planes')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Pedir otro viaje' }));
    expect(reiniciar).toHaveBeenCalled();
  });

  it('cancela con motivo e Idempotency-Key', async () => {
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('buscando') })
      )
    );

    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    servidor.use(
      http.post(`*/api/despacho/solicitudes/${SOLICITUD_ID}/cancelacion`, async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ solicitud: crearSolicitud('cancelada') });
      })
    );

    const usuario = userEvent.setup();
    render(EsperaAsignacionHarness, {
      props: { cliente: crearCliente(), solicitudId: SOLICITUD_ID }
    });

    await usuario.click(await screen.findByRole('button', { name: 'Cancelar solicitud' }));
    const motivo = screen.getByLabelText('Motivo de la cancelación');
    await usuario.type(motivo, 'no');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(
      await screen.findByText('El motivo debe tener al menos 5 caracteres.')
    ).toBeInTheDocument();
    expect(claveRecibida).toBeNull();

    await usuario.clear(motivo);
    await usuario.type(motivo, 'Cambié de planes');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText('La solicitud fue cancelada.')).toBeInTheDocument();
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpoRecibido).toEqual({ motivo: 'Cambié de planes' });
  });
});
