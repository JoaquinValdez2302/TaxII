import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoSse } from '$lib/api/sse.js';
import type { Viaje } from '$lib/features/viajes/tipos.js';
import { establecerParamsDePrueba, establecerRutaDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import OperadorViajePageHarness from './OperadorViajePageHarness.svelte';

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

const VIAJE_ID = 'a1b2c3d4-0000-4000-8000-000000000501';
const SOLICITUD_ID = 'e5f6a7b8-0000-4000-8000-000000000401';
const CLIENTE_ID = 'c1c2c3c4-0000-4000-8000-000000000001';
const CONDUCTOR_ID = 'd1d2d3d4-0000-4000-8000-000000000002';
const VEHICULO_ID = 'f1f2f3f4-0000-4000-8000-000000000010';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Origen 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Destino 200' };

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

function renderPagina(): void {
  render(OperadorViajePageHarness, { props: { cliente: crearCliente() } });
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

async function escribirMotivo(usuario: UserEvent, texto: string) {
  const motivo = screen.getByLabelText('Motivo de la cancelación');
  await usuario.type(motivo, texto);
  return motivo;
}

describe('detalle de viaje del operador', () => {
  beforeEach(() => {
    sseMock.opciones = null;
    sseMock.llamadas = 0;
    establecerParamsDePrueba({ id: VIAJE_ID });
    establecerRutaDePrueba('/operador/viajes/[id]');
  });

  it('carga el resumen con los identificadores y los indicadores del viaje', async () => {
    instalarViaje(crearViaje({ codigoEmitido: true, inicioBloqueado: true }));

    renderPagina();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Viaje #a1b2c3d4' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Av\. Origen 100/)).toBeInTheDocument();
    expect(screen.getByText(/Av\. Destino 200/)).toBeInTheDocument();
    expect(screen.getByText('Conductor asignado')).toBeInTheDocument();
    expect(screen.getByText('2.1 km · 7 min')).toBeInTheDocument();
    expect(screen.getByText('Todavía no informado')).toBeInTheDocument();
    expect(screen.getByTitle(CLIENTE_ID)).toHaveTextContent('c1c2c3c4');
    expect(screen.getByTitle(CONDUCTOR_ID)).toHaveTextContent('d1d2d3d4');
    expect(screen.getByTitle(VEHICULO_ID)).toHaveTextContent('f1f2f3f4');
    expect(screen.getByText(/4 plazas/)).toBeInTheDocument();
    expect(screen.getByText('Código emitido')).toBeInTheDocument();
    expect(screen.getByText('Inicio bloqueado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a operación' })).toHaveAttribute(
      'href',
      '/operador'
    );
  });

  it('aplica el snapshot SSE al estado y a la posición del conductor', async () => {
    instalarViaje(crearViaje());

    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();

    emitir('snapshot', {
      ...crearViaje({ estado: 'arribado', arribadoEn: '2026-01-01T10:02:00.000Z' }),
      posicionConductor: {
        latitud: -34.61,
        longitud: -58.39,
        registradaEn: new Date().toISOString()
      }
    });

    expect(await screen.findByText('Conductor en el punto de origen')).toBeInTheDocument();
    expect(screen.getByText('Dónde está tu conductor')).toBeInTheDocument();
    expect(screen.getByText(/-34\.61000, -58\.39000/)).toBeInTheDocument();
  });

  it('agrega las transiciones SSE a la línea de tiempo', async () => {
    instalarViaje(crearViaje());

    renderPagina();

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
    expect(screen.getByText('Conductor en el punto de origen')).toBeInTheDocument();
  });

  it('cancela con motivo e Idempotency-Key y muestra el cierre de la solicitud', async () => {
    instalarViaje(crearViaje());

    let clave: string | null = null;
    let cuerpo: unknown = null;
    const cancelado = crearViaje({
      estado: 'cancelado',
      canceladoEn: '2026-01-01T10:05:00.000Z',
      canceladoPor: 'operador',
      motivoCancelacion: 'Emergencia en la vía'
    });

    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/cancelacion-operador`, async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({ viaje: cancelado, solicitudReabierta: false });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    await escribirMotivo(usuario, 'Emergencia en la vía');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText('Operaciones canceló el viaje.')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Emergencia en la vía')).toBeInTheDocument();
    expect(screen.getByText(/La solicitud quedó cerrada/)).toBeInTheDocument();
    expect(screen.getByText('Cancelado', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar cancelación' })).not.toBeInTheDocument();
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpo).toEqual({ motivo: 'Emergencia en la vía' });
  });

  it('valida el motivo antes de enviar y no hace ninguna petición', async () => {
    instalarViaje(crearViaje());

    let llamadas = 0;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/cancelacion-operador`, () => {
        llamadas += 1;
        return HttpResponse.json({
          viaje: crearViaje({ estado: 'cancelado' }),
          solicitudReabierta: false
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    const motivo = await escribirMotivo(usuario, 'no');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(
      await screen.findByText('El motivo debe tener al menos 5 caracteres.')
    ).toBeInTheDocument();
    expect(motivo).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas).toBe(0);
  });

  it('oculta la cancelación en viajes terminales y no abre el flujo SSE', async () => {
    instalarViaje(
      crearViaje({
        estado: 'finalizado',
        finalizadoEn: '2026-01-01T11:00:00.000Z',
        recorrido: { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null }
      })
    );

    renderPagina();

    expect(await screen.findByText(/El viaje está finalizado/)).toBeInTheDocument();
    expect(await screen.findByText('Conexión cerrada')).toBeInTheDocument();
    expect(screen.queryByLabelText('Motivo de la cancelación')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar cancelación' })).not.toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('conserva la misma Idempotency-Key al reintentar una cancelación fallida', async () => {
    instalarViaje(crearViaje());

    const claves: (string | null)[] = [];
    let intentos = 0;
    const cancelado = crearViaje({
      estado: 'cancelado',
      canceladoEn: '2026-01-01T10:05:00.000Z',
      canceladoPor: 'operador',
      motivoCancelacion: 'Vehículo demorado'
    });

    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/cancelacion-operador`, ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        intentos += 1;
        if (intentos === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos cancelar el viaje.',
                requestId: 'req-cancelacion-500'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ viaje: cancelado, solicitudReabierta: false });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    await escribirMotivo(usuario, 'Vehículo demorado');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText(/No pudimos cancelar el viaje\./)).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-cancelacion-500')).toBeInTheDocument();
    expect(claves).toHaveLength(1);

    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText('Operaciones canceló el viaje.')).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBeTruthy();
    expect(claves[1]).toBe(claves[0]);
  });

  it('muestra el actor, el motivo y el cargo de una cancelación ajena', async () => {
    instalarViaje(
      crearViaje({
        estado: 'cancelado',
        canceladoEn: '2026-01-01T10:05:00.000Z',
        canceladoPor: 'cliente',
        motivoCancelacion: 'Cambié de planes',
        cargoCancelacion: {
          aplica: true,
          motivo: 'El conductor ya había arribado.',
          importe: 605,
          moneda: 'ARS',
          origen: 'tarifas'
        }
      })
    );

    renderPagina();

    expect(await screen.findByText('El pasajero canceló el viaje.')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Cambié de planes')).toBeInTheDocument();
    expect(screen.getByText('Cargo por cancelación (simulado)')).toBeInTheDocument();
    expect(screen.getByText(/605\.00/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar cancelación' })).not.toBeInTheDocument();
  });
});
