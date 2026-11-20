import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoSse } from '$lib/api/sse.js';
import type { Viaje } from '$lib/features/viajes/tipos.js';
import { establecerParamsDePrueba, establecerRutaDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import ViajePageHarness from './ViajePageHarness.svelte';

interface OpcionesSseMock {
  onEvento: (evento: EventoSse<unknown>) => void;
  onConectado?: () => void;
  onReconectando?: (intento: number, error: unknown) => void;
  onError?: (error: unknown) => void;
  onCerrado?: () => void;
  signal?: AbortSignal;
}

const sseMock = vi.hoisted(() => ({
  llamadas: 0,
  opciones: null as OpcionesSseMock | null
}));

vi.mock('$lib/api/sse.js', () => ({
  suscribirSse: vi.fn((_ruta: string, opciones: OpcionesSseMock) => {
    sseMock.opciones = opciones;
    sseMock.llamadas += 1;
    return Promise.resolve();
  })
}));

const VIAJE_ID = '00000000-0000-4000-8000-000000000501';
const SOLICITUD_ID = '00000000-0000-4000-8000-000000000401';
const CLIENTE_ID = '00000000-0000-4000-8000-000000000001';
const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
const VEHICULO_ID = '00000000-0000-4000-8000-000000000010';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' };

function crearViaje(overrides: Partial<Viaje> = {}): Viaje {
  return {
    id: VIAJE_ID,
    solicitudId: SOLICITUD_ID,
    clienteUsuarioId: CLIENTE_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    vehiculoId: VEHICULO_ID,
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
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:00:00.000Z',
    ...overrides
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

function instalarViaje(viaje: Viaje): void {
  servidor.use(http.get(`*/api/viajes/${VIAJE_ID}`, () => HttpResponse.json({ viaje })));
}

function emitir(evento: string, datos: unknown, id?: string): void {
  sseMock.opciones?.onEvento({ evento, datos, id });
}

function transicion(datos: Record<string, unknown>): void {
  if (typeof datos.tipo === 'string') {
    emitir(datos.tipo, datos, String(datos.secuencia));
  }
}

async function esperarSuscripcion(): Promise<void> {
  await waitFor(() => expect(sseMock.opciones).not.toBeNull());
}

describe('viaje activo del pasajero', () => {
  beforeEach(() => {
    sseMock.opciones = null;
    sseMock.llamadas = 0;
    establecerParamsDePrueba({ id: VIAJE_ID });
    establecerRutaDePrueba('/pasajero/viaje/[id]');
  });

  it('carga el viaje inicial y muestra su resumen', async () => {
    instalarViaje(crearViaje());

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Resumen')).toBeInTheDocument();
    expect(screen.getByText(/Av\. Casa 100/)).toBeInTheDocument();
    expect(screen.getByText(/Av\. Trabajo 200/)).toBeInTheDocument();
    expect(screen.getByText('Asignado')).toBeInTheDocument();
  });

  it('muestra 404 cuando el viaje no existe', async () => {
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}`, () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'VIAJE_NO_ENCONTRADO',
              mensaje: 'El viaje no existe.',
              requestId: 'req-404'
            }
          },
          { status: 404 }
        )
      )
    );

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('No encontramos el viaje')).toBeInTheDocument();
    expect(screen.getByText('El viaje no existe.')).toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('muestra 403 para un viaje ajeno', async () => {
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}`, () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'VIAJE_AJENO',
              mensaje: 'No tiene acceso a este viaje.',
              requestId: 'req-403'
            }
          },
          { status: 403 }
        )
      )
    );

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('No tiene acceso a este viaje.')).toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('aplica el snapshot SSE antes que los eventos vivos', async () => {
    instalarViaje(crearViaje());

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();

    emitir(
      'snapshot',
      crearViaje({
        estado: 'arribado',
        arribadoEn: '2026-01-01T10:02:00.000Z'
      })
    );

    expect(await screen.findByText('Conductor arribado')).toBeInTheDocument();
  });

  it('actualiza estado y línea de tiempo con eventos SSE', async () => {
    instalarViaje(crearViaje());

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    sseMock.opciones?.onConectado?.();

    expect(await screen.findByText('En vivo')).toBeInTheDocument();

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 2,
      tipo: 'conductor_arribo',
      estadoAnterior: 'asignado',
      estadoNuevo: 'arribado',
      motivo: null,
      creadoEn: '2026-01-01T10:02:00.000Z'
    });

    expect(await screen.findByText('Conductor arribó')).toBeInTheDocument();
    expect(screen.getByText('Asignado → Conductor arribado')).toBeInTheDocument();
    expect(screen.getAllByText('Conductor arribado').length).toBeGreaterThan(0);
  });

  it('muestra conectando, en vivo, reconectando y cerrado', async () => {
    instalarViaje(crearViaje());

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    expect(screen.getByText('Conectando…')).toBeInTheDocument();

    sseMock.opciones?.onConectado?.();
    expect(await screen.findByText('En vivo')).toBeInTheDocument();

    sseMock.opciones?.onReconectando?.(1, new Error('corte'));
    expect(await screen.findByText('Reconectando…')).toBeInTheDocument();

    sseMock.opciones?.onCerrado?.();
    expect(await screen.findByText('Conexión cerrada')).toBeInTheDocument();
  });

  it('emite el código una vez y lo limpia al iniciar el viaje', async () => {
    instalarViaje(crearViaje());

    let claveCodigo: string | null = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/codigo-verificacion`, ({ request }) => {
        claveCodigo = request.headers.get('Idempotency-Key');
        return HttpResponse.json({
          viaje: crearViaje({ codigoEmitido: true }),
          codigoVerificacion: '482913'
        });
      })
    );

    const usuario = userEvent.setup();
    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    await usuario.click(screen.getByRole('button', { name: 'Generar código de verificación' }));

    expect(await screen.findByText('482913')).toBeInTheDocument();
    expect(screen.getByText(/Se muestra una sola vez/)).toBeInTheDocument();
    expect(claveCodigo).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(window.localStorage.getItem('taxii.codigo')).toBeNull();
    expect(window.sessionStorage.getItem('taxii.codigo')).toBeNull();

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 3,
      tipo: 'viaje_iniciado',
      estadoAnterior: 'arribado',
      estadoNuevo: 'en_curso',
      motivo: null,
      creadoEn: '2026-01-01T10:03:00.000Z'
    });

    await waitFor(() => expect(screen.queryByText('482913')).not.toBeInTheDocument());
    expect(await screen.findByText('En curso')).toBeInTheDocument();
  });

  it('no conserva el código al desmontar la página', async () => {
    instalarViaje(crearViaje());
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/codigo-verificacion`, () =>
        HttpResponse.json({
          viaje: crearViaje({ codigoEmitido: true }),
          codigoVerificacion: '482913'
        })
      )
    );

    const usuario = userEvent.setup();
    const { unmount } = render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    await usuario.click(screen.getByRole('button', { name: 'Generar código de verificación' }));
    expect(await screen.findByText('482913')).toBeInTheDocument();

    unmount();

    expect(screen.queryByText('482913')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('taxii.codigo')).toBeNull();
    expect(window.sessionStorage.getItem('taxii.codigo')).toBeNull();
  });

  it('cancela con motivo e Idempotency-Key y muestra el cargo simulado', async () => {
    instalarViaje(crearViaje());

    let claveCancelacion: string | null = null;
    let cuerpoCancelacion: unknown = null;
    const cancelado = crearViaje({
      estado: 'cancelado',
      canceladoEn: '2026-01-01T10:05:00.000Z',
      canceladoPor: 'cliente',
      motivoCancelacion: 'Cambié de planes',
      cargoCancelacion: {
        aplica: true,
        motivo: 'El conductor ya había arribado.',
        importe: 605,
        moneda: 'ARS',
        origen: 'tarifas-simulado'
      }
    });

    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/cancelacion-cliente`, async ({ request }) => {
        claveCancelacion = request.headers.get('Idempotency-Key');
        cuerpoCancelacion = await request.json();
        return HttpResponse.json({ viaje: cancelado, solicitudReabierta: false });
      })
    );

    const usuario = userEvent.setup();
    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    await usuario.click(screen.getByRole('button', { name: 'Cancelar viaje' }));
    const motivo = screen.getByLabelText('Motivo de la cancelación');
    await usuario.type(motivo, 'no');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(
      await screen.findByText('El motivo debe tener al menos 5 caracteres.')
    ).toBeInTheDocument();
    expect(claveCancelacion).toBeNull();

    await usuario.clear(motivo);
    await usuario.type(motivo, 'Cambié de planes');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText('El viaje fue cancelado.')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Cambié de planes')).toBeInTheDocument();
    expect(screen.getByText('Cargo por cancelación (simulado)')).toBeInTheDocument();
    expect(screen.getByText(/605\.00/)).toBeInTheDocument();
    expect(claveCancelacion).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpoCancelacion).toEqual({ motivo: 'Cambié de planes' });
  });

  it('al finalizar muestra la acción de calificar y deja de procesar eventos', async () => {
    instalarViaje(crearViaje());

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    sseMock.opciones?.onConectado?.();

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 2,
      tipo: 'viaje_finalizado',
      estadoAnterior: 'en_curso',
      estadoNuevo: 'finalizado',
      motivo: null,
      creadoEn: '2026-01-01T10:30:00.000Z',
      recorrido: { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null }
    });

    expect(await screen.findByRole('link', { name: 'Calificar viaje' })).toHaveAttribute(
      'href',
      '/pasajero/historial'
    );
    expect(await screen.findByText('Conexión cerrada')).toBeInTheDocument();
    await waitFor(() => expect(sseMock.opciones?.signal?.aborted).toBe(true));

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 3,
      tipo: 'viaje_cancelado',
      estadoAnterior: 'finalizado',
      estadoNuevo: 'cancelado',
      motivo: 'Evento tardío',
      creadoEn: '2026-01-01T10:31:00.000Z'
    });

    expect(screen.queryByText('Evento tardío')).not.toBeInTheDocument();
    expect(screen.getAllByText('Finalizado').length).toBeGreaterThan(0);
    expect(screen.queryByText('Cancelado')).not.toBeInTheDocument();
  });
});
