import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoSse } from '$lib/api/sse.js';
import type { Usuario } from '$lib/api/tipos.js';
import type { PasajeroViaje, Viaje } from '$lib/features/viajes/tipos.js';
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

const estadoSesion = vi.hoisted(() => ({
  usuario: null as Usuario | null
}));

vi.mock('$lib/auth/sesion.svelte.js', () => ({
  sesion: {
    get usuario() {
      return estadoSesion.usuario;
    },
    get inicializada() {
      return true;
    },
    get estaAutenticado() {
      return estadoSesion.usuario !== null;
    }
  }
}));

const VIAJE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SOLICITUD_ID = '00000000-0000-4000-8000-000000000401';
const CLIENTE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACOMPANANTE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
const VEHICULO_ID = '00000000-0000-4000-8000-000000000010';
const PASAJERO_ID = '00000000-0000-4000-8000-000000000601';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' };

const ENLACE = `${window.location.origin}/pasajero/compartidos?viaje=${encodeURIComponent(
  VIAJE_ID
)}`;

function crearUsuario(id: string): Usuario {
  return {
    id,
    email: 'pasajero@ejemplo.com',
    nombre: 'Persona Pasajera',
    rol: 'pasajero',
    estado: 'activo',
    creadoEn: '2026-01-01T00:00:00.000Z'
  };
}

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

function crearPasajeros() {
  const principal: PasajeroViaje = {
    id: null,
    viajeId: VIAJE_ID,
    clienteUsuarioId: CLIENTE_ID,
    principal: true,
    origen: ORIGEN,
    destino: DESTINO,
    estado: 'activo',
    incorporadoEn: '2026-01-01T10:00:00.000Z'
  };
  const acompanante: PasajeroViaje = {
    id: PASAJERO_ID,
    viajeId: VIAJE_ID,
    clienteUsuarioId: ACOMPANANTE_ID,
    principal: false,
    origen: { latitud: -34.61, longitud: -58.4, direccion: 'Av. Compañero 300' },
    destino: DESTINO,
    estado: 'activo',
    desvioMetros: 850,
    demoraSegundos: 240,
    precio: {
      importe: 920.5,
      moneda: 'ARS',
      origen: 'tarifas',
      reglaReparto: 'partes_iguales'
    },
    incorporadoEn: '2026-01-01T10:05:00.000Z'
  };

  return {
    capacidadPasajeros: 4,
    lugaresDisponibles: 2,
    pasajeros: [principal, acompanante]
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

function instalarPasajeros(): void {
  servidor.use(
    http.get(`*/api/viajes/${VIAJE_ID}/pasajeros`, () => HttpResponse.json(crearPasajeros()))
  );
}

function errorDeParticipantes(estado: number, codigo: string) {
  return HttpResponse.json(
    {
      error: {
        codigo,
        mensaje: estado === 403 ? 'No tiene acceso a este viaje.' : 'El viaje no existe.',
        requestId: `req-${estado}`
      }
    },
    { status: estado }
  );
}

describe('viaje compartido en el detalle del pasajero', () => {
  beforeEach(() => {
    sseMock.opciones = null;
    sseMock.llamadas = 0;
    estadoSesion.usuario = null;
    establecerParamsDePrueba({ id: VIAJE_ID });
    establecerRutaDePrueba('/pasajero/viaje/[id]');
  });

  it('muestra a los participantes y el bloque para compartir al pasajero principal', async () => {
    estadoSesion.usuario = crearUsuario(CLIENTE_ID);
    instalarViaje(crearViaje());
    instalarPasajeros();

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Pasajeros del viaje')).toBeInTheDocument();
    expect(await screen.findByText(/Pasajero principal/)).toBeInTheDocument();
    expect(screen.getByText(/Acompañante/)).toBeInTheDocument();
    expect(screen.getByText('aaaaaaaa')).toBeInTheDocument();
    expect(screen.getByText('bbbbbbbb')).toBeInTheDocument();
    expect(screen.getByText('2 de 4 lugares ocupados · 2 disponibles')).toBeInTheDocument();

    expect(screen.getByText('Compartir viaje')).toBeInTheDocument();
    expect(screen.getByText(ENLACE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeInTheDocument();

    // La incorporación vive en su propia página: acá no hay formulario para sumarse.
    expect(screen.queryByLabelText('Identificador del viaje')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cotizar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sumarme' })).not.toBeInTheDocument();
  });

  it('oculta la tarjeta de participantes cuando el backend responde 404', async () => {
    estadoSesion.usuario = crearUsuario(CLIENTE_ID);
    instalarViaje(crearViaje());

    let consultado = false;
    let liberar: () => void = () => {};
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}/pasajeros`, async () => {
        consultado = true;
        await espera;
        return errorDeParticipantes(404, 'VIAJE_NO_ENCONTRADO');
      })
    );

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Resumen')).toBeInTheDocument();
    await waitFor(() => expect(consultado).toBe(true));
    expect(await screen.findByText('Pasajeros del viaje')).toBeInTheDocument();

    liberar();

    await waitFor(() => expect(screen.queryByText('Pasajeros del viaje')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // El bloque para compartir no depende del listado: el principal sigue viéndolo.
    expect(screen.getByText('Compartir viaje')).toBeInTheDocument();
  });

  it('oculta la tarjeta de participantes cuando el backend responde 403', async () => {
    estadoSesion.usuario = crearUsuario(ACOMPANANTE_ID);
    instalarViaje(crearViaje());
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}/pasajeros`, () => errorDeParticipantes(403, 'VIAJE_AJENO'))
    );

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Resumen')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Pasajeros del viaje')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('no muestra el bloque para compartir a un acompañante', async () => {
    estadoSesion.usuario = crearUsuario(ACOMPANANTE_ID);
    instalarViaje(crearViaje());
    instalarPasajeros();

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Pasajeros del viaje')).toBeInTheDocument();
    expect(screen.queryByText('Compartir viaje')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar enlace' })).not.toBeInTheDocument();
  });

  it('no muestra el bloque para compartir cuando el viaje ya no admite incorporaciones', async () => {
    estadoSesion.usuario = crearUsuario(CLIENTE_ID);
    instalarViaje(crearViaje({ estado: 'en_curso' }));
    instalarPasajeros();

    render(ViajePageHarness, { props: { cliente: crearCliente() } });

    expect(await screen.findByText('Pasajeros del viaje')).toBeInTheDocument();
    expect(screen.queryByText('Compartir viaje')).not.toBeInTheDocument();
  });
});
