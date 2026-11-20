import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DireccionFrecuente, PreferenciasCliente } from '$lib/features/clientes/tipos.js';
import type { Viaje } from '$lib/features/viajes/tipos.js';
import type { RespuestaEstimacion, SolicitudDespacho } from '$lib/features/despacho/tipos.js';
import { servidor } from './servidor.js';
import SolicitudPageHarness from './SolicitudPageHarness.svelte';

// El mapa real no se renderiza en jsdom. El componente debe degradar al
// formulario manual cuando la carga dinámica de Leaflet no está disponible.
vi.mock('leaflet', () => ({ default: {} }));

const CLIENTE_ID = '00000000-0000-4000-8000-000000000001';
const SOLICITUD_ID = '00000000-0000-4000-8000-000000000401';
const VIAJE_ID = '00000000-0000-4000-8000-000000000501';

const CASA: DireccionFrecuente = {
  id: '00000000-0000-4000-8000-000000000201',
  clienteId: '00000000-0000-4000-8000-000000000100',
  etiqueta: 'Casa',
  direccion: 'Av. Casa 100',
  tipo: 'ambos',
  latitud: -34.6037,
  longitud: -58.3816,
  favorita: true,
  ultimoUsoEn: null,
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

const TRABAJO: DireccionFrecuente = {
  ...CASA,
  id: '00000000-0000-4000-8000-000000000202',
  etiqueta: 'Trabajo',
  direccion: 'Av. Trabajo 200',
  latitud: -34.6158,
  longitud: -58.4333,
  favorita: false
};

const PREFERENCIAS: PreferenciasCliente = {
  clienteId: CASA.clienteId,
  tipoVehiculo: 'cualquiera',
  canalComunicacion: 'email',
  requiereAccesibilidad: false,
  detalleAccesibilidad: null,
  actualizadoEn: null
};

const ESTIMACION: RespuestaEstimacion = {
  origen: { latitud: CASA.latitud!, longitud: CASA.longitud!, direccion: CASA.direccion },
  destino: { latitud: TRABAJO.latitud!, longitud: TRABAJO.longitud!, direccion: TRABAJO.direccion },
  estimacion: { distanciaMetros: 2100, duracionSegundos: 420 }
};

function crearSolicitud(estado: SolicitudDespacho['estado'] = 'buscando'): SolicitudDespacho {
  return {
    id: SOLICITUD_ID,
    clienteUsuarioId: CLIENTE_ID,
    reservaId: null,
    origen: ESTIMACION.origen,
    destino: ESTIMACION.destino,
    tipoVehiculo: null,
    plazas: 1,
    accesible: false,
    estado,
    conductorUsuarioId: estado === 'asignada' ? '00000000-0000-4000-8000-000000000002' : null,
    vehiculoId: estado === 'asignada' ? '00000000-0000-4000-8000-000000000010' : null,
    estimacion: ESTIMACION.estimacion,
    buscaHasta: '2026-01-01T10:05:00.000Z',
    asignadaEn: estado === 'asignada' ? '2026-01-01T10:01:00.000Z' : null,
    cerradaEn:
      estado === 'cancelada' || estado === 'sin_conductores' ? '2026-01-01T10:02:00.000Z' : null,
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
  origen: ESTIMACION.origen,
  destino: ESTIMACION.destino,
  estado: 'asignado',
  estimacion: ESTIMACION.estimacion,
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

function instalarBase({
  direcciones = [CASA, TRABAJO],
  solicitudes = [] as SolicitudDespacho[],
  preferencias = PREFERENCIAS
} = {}): void {
  servidor.use(
    http.get('*/api/despacho/solicitudes/me', () => HttpResponse.json({ solicitudes })),
    http.get('*/api/clientes/me/direcciones', () => HttpResponse.json({ direcciones })),
    http.get('*/api/clientes/me/preferencias', () => HttpResponse.json({ preferencias }))
  );
}

function renderPagina(cliente = crearCliente()): void {
  render(SolicitudPageHarness, { props: { cliente } });
}

async function elegirDirecciones(usuario: ReturnType<typeof userEvent.setup>): Promise<void> {
  await waitFor(() => {
    expect(screen.getByLabelText('Usar dirección guardada para Origen')).toBeInTheDocument();
  });
  await usuario.selectOptions(
    screen.getByLabelText('Usar dirección guardada para Origen'),
    CASA.id
  );
  await usuario.selectOptions(
    screen.getByLabelText('Usar dirección guardada para Destino'),
    TRABAJO.id
  );
}

describe('pedido de viaje del pasajero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('estima distancia y duración sin mostrar un precio', async () => {
    instalarBase();

    let cuerpoEstimacion: unknown = null;
    servidor.use(
      http.post('*/api/despacho/estimaciones', async ({ request }) => {
        cuerpoEstimacion = await request.json();
        return HttpResponse.json(ESTIMACION);
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await elegirDirecciones(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Calcular estimación' }));

    expect(await screen.findByText('2.1 km')).toBeInTheDocument();
    expect(screen.getByText('7 min')).toBeInTheDocument();
    expect(cuerpoEstimacion).toEqual({
      origen: { latitud: CASA.latitud, longitud: CASA.longitud, direccion: CASA.direccion },
      destino: {
        latitud: TRABAJO.latitud,
        longitud: TRABAJO.longitud,
        direccion: TRABAJO.direccion
      }
    });
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ARS/)).not.toBeInTheDocument();
  });

  it('muestra el error del backend al estimar', async () => {
    instalarBase();
    servidor.use(
      http.post('*/api/despacho/estimaciones', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'MAPAS_NO_DISPONIBLE',
              mensaje: 'No pudimos calcular la estimación.',
              requestId: 'req-estimacion'
            }
          },
          { status: 503 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderPagina();

    await elegirDirecciones(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Calcular estimación' }));

    expect(await screen.findByText('No pudimos calcular la estimación.')).toBeInTheDocument();
  });

  it('valida que el destino sea distinto y las coordenadas estén dentro de rango', async () => {
    instalarBase();

    let peticionesEstimacion = 0;
    servidor.use(
      http.post('*/api/despacho/estimaciones', () => {
        peticionesEstimacion += 1;
        return HttpResponse.json(ESTIMACION);
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await elegirDirecciones(usuario);
    await usuario.selectOptions(
      screen.getByLabelText('Usar dirección guardada para Destino'),
      CASA.id
    );
    await usuario.click(screen.getByRole('button', { name: 'Calcular estimación' }));

    expect(await screen.findByText('El destino debe ser distinto del origen.')).toBeInTheDocument();
    expect(peticionesEstimacion).toBe(0);

    const latitudOrigen = screen.getByLabelText('Origen: latitud');
    await usuario.clear(latitudOrigen);
    await usuario.type(latitudOrigen, '999');
    await usuario.click(screen.getByRole('button', { name: 'Calcular estimación' }));

    expect(await screen.findByText('La latitud debe estar entre -90 y 90.')).toBeInTheDocument();
    expect(peticionesEstimacion).toBe(0);
  });

  it('permite usar coordenadas manuales cuando no hay direcciones guardadas', async () => {
    instalarBase({ direcciones: [] });
    servidor.use(http.post('*/api/despacho/estimaciones', () => HttpResponse.json(ESTIMACION)));

    const usuario = userEvent.setup();
    renderPagina();

    expect(
      (
        await screen.findAllByText(
          'No tenés direcciones guardadas con coordenadas. Ingresá latitud y longitud manualmente.'
        )
      ).length
    ).toBeGreaterThan(0);
    expect(
      await screen.findByText(
        'No pudimos cargar el mapa. Podés usar direcciones guardadas o coordenadas manuales.'
      )
    ).toBeInTheDocument();
    await usuario.type(screen.getByLabelText('Origen: latitud'), '-34.6037');
    await usuario.type(screen.getByLabelText('Origen: longitud'), '-58.3816');
    await usuario.type(screen.getByLabelText('Destino: latitud'), '-34.6158');
    await usuario.type(screen.getByLabelText('Destino: longitud'), '-58.4333');
    await usuario.click(screen.getByRole('button', { name: 'Calcular estimación' }));

    expect(await screen.findByText('2.1 km')).toBeInTheDocument();
  });

  it('completa tipo de vehículo y accesibilidad desde las preferencias', async () => {
    instalarBase({
      preferencias: {
        ...PREFERENCIAS,
        tipoVehiculo: 'auto',
        requiereAccesibilidad: true,
        detalleAccesibilidad: 'Rampa'
      }
    });

    renderPagina();

    const tipo = await screen.findByLabelText('Tipo de vehículo');
    await waitFor(() => expect(tipo).toHaveValue('auto'));
    expect(screen.getByRole('checkbox', { name: /Necesito accesibilidad/ })).toBeChecked();
    expect(screen.getByLabelText('Plazas')).toHaveValue('1');
  });

  it('crea la solicitud con Idempotency-Key y muestra la espera', async () => {
    instalarBase();

    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    const solicitud = crearSolicitud('buscando');

    servidor.use(
      http.post('*/api/despacho/solicitudes', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ solicitud, ofertasEmitidas: 2 }, { status: 201 });
      }),
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () => HttpResponse.json({ solicitud }))
    );

    const usuario = userEvent.setup();
    renderPagina();

    await elegirDirecciones(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Pedir viaje' }));

    expect(await screen.findByText('Buscando un conductor…')).toBeInTheDocument();
    expect(
      screen.getByText('Se notificaron 2 conductores en la primera ronda.')
    ).toBeInTheDocument();
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpoRecibido).toEqual({
      origen: { latitud: CASA.latitud, longitud: CASA.longitud, direccion: CASA.direccion },
      destino: {
        latitud: TRABAJO.latitud,
        longitud: TRABAJO.longitud,
        direccion: TRABAJO.direccion
      },
      tipoVehiculo: null,
      plazas: 1,
      accesible: false
    });
  });

  it('restaura una solicitud activa existente al entrar a la página', async () => {
    instalarBase({ solicitudes: [crearSolicitud('buscando')] });
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('buscando') })
      )
    );

    renderPagina();

    expect(await screen.findByText('Buscando un conductor…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir viaje' })).not.toBeInTheDocument();
  });

  it('enlaza al viaje activo cuando la solicitud ya está asignada', async () => {
    instalarBase({ solicitudes: [crearSolicitud('asignada')] });
    servidor.use(
      http.get(`*/api/despacho/solicitudes/${SOLICITUD_ID}`, () =>
        HttpResponse.json({ solicitud: crearSolicitud('asignada') })
      ),
      http.get('*/api/viajes/me/activo', () => HttpResponse.json({ viaje: VIAJE }))
    );

    renderPagina();

    const enlace = await screen.findByRole('link', { name: 'Ir al viaje activo' });
    expect(enlace).toHaveAttribute('href', `/pasajero/viaje/${VIAJE_ID}`);
  });
});
