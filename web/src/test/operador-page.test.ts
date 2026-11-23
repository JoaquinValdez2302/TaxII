import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { SolicitudOperacion, Viaje } from '$lib/features/operador/tipos.js';
import { servidor } from './servidor.js';
import OperadorPageHarness from './OperadorPageHarness.svelte';

const CLIENTE_ID = '11111111-1111-4111-8111-111111111111';
const CONDUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const VEHICULO_ID = '33333333-3333-4333-8333-333333333333';
const SOLICITUD_ID = '44444444-4444-4444-8444-444444444444';

const ORIGEN: Viaje['origen'] = {
  latitud: -34.6037,
  longitud: -58.3816,
  direccion: 'Av. de Mayo 1370'
};

const DESTINO: Viaje['destino'] = {
  latitud: -34.6158,
  longitud: -58.4333,
  direccion: 'Av. Corrientes 5000'
};

function crearViaje(id: string, overrides: Partial<Viaje> = {}): Viaje {
  return {
    id,
    solicitudId: SOLICITUD_ID,
    clienteUsuarioId: CLIENTE_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    vehiculoId: VEHICULO_ID,
    origen: ORIGEN,
    destino: DESTINO,
    estado: 'asignado',
    capacidadPasajeros: 4,
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    recorrido: null,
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

function crearSolicitud(
  id: string,
  overrides: Partial<SolicitudOperacion> = {}
): SolicitudOperacion {
  return {
    id,
    clienteUsuarioId: CLIENTE_ID,
    reservaId: null,
    origen: ORIGEN,
    destino: DESTINO,
    tipoVehiculo: null,
    plazas: 1,
    accesible: false,
    estado: 'buscando',
    conductorUsuarioId: null,
    vehiculoId: null,
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    buscaHasta: '2026-01-01T10:05:00.000Z',
    asignadaEn: null,
    cerradaEn: null,
    motivoCierre: null,
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:00:00.000Z',
    ofertasEmitidas: 3,
    ofertasVigentes: 2,
    ...overrides
  };
}

interface RespuestaMsw {
  cuerpo: Record<string, unknown>;
  estado?: number;
}

function instalarViajes(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/operador/viajes', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      const { cuerpo, estado = 200 } = responder(url);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return pedidos;
}

function instalarSolicitudes(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/operador/solicitudes', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      const { cuerpo, estado = 200 } = responder(url);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return pedidos;
}

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina(): QueryClient {
  const cliente = crearCliente();
  render(OperadorPageHarness, { props: { cliente } });
  return cliente;
}

describe('panel de operación', () => {
  it('carga la cola de viajes por defecto con estado=activo', async () => {
    const pedidos = instalarViajes(() => ({
      cuerpo: {
        viajes: [
          crearViaje('00000000-0000-4000-8000-000000000901', {
            origen: { ...ORIGEN, direccion: 'Origen de la cola de viajes' }
          })
        ],
        siguienteCursor: null,
        total: 1
      }
    }));

    renderPagina();

    expect(await screen.findByText(/Origen de la cola de viajes/)).toBeInTheDocument();
    expect(pedidos[0]?.searchParams.get('estado')).toBe('activo');
    expect(pedidos[0]?.searchParams.get('limite')).toBe('20');
    expect(screen.getByText('Mostrando 1 de 1 viajes')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Viajes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Solicitudes' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
  });

  it('enlaza cada viaje con su detalle desde la tarjeta', async () => {
    const viaje = crearViaje('00000000-0000-4000-8000-000000000908', {
      origen: { ...ORIGEN, direccion: 'Origen con detalle' }
    });

    instalarViajes(() => ({
      cuerpo: { viajes: [viaje], siguienteCursor: null, total: 1 }
    }));

    renderPagina();

    const enlace = await screen.findByRole('link', { name: 'Ver detalle' });
    expect(enlace).toHaveAttribute('href', `/operador/viajes/${viaje.id}`);

    enlace.focus();
    expect(document.activeElement).toBe(enlace);
  });

  it('consulta las solicitudes con estado=buscando al cambiar de pestaña', async () => {
    instalarViajes(() => ({
      cuerpo: { viajes: [], siguienteCursor: null, total: 0 }
    }));
    const pedidosSolicitudes = instalarSolicitudes(() => ({
      cuerpo: {
        solicitudes: [
          crearSolicitud('00000000-0000-4000-8000-000000000902', {
            origen: { ...ORIGEN, direccion: 'Origen de la solicitud' }
          })
        ],
        siguienteCursor: null,
        total: 1
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No hay viajes activos')).toBeInTheDocument();
    expect(pedidosSolicitudes).toHaveLength(0);

    await usuario.click(screen.getByRole('tab', { name: 'Solicitudes' }));

    expect(await screen.findByText(/Origen de la solicitud/)).toBeInTheDocument();
    await waitFor(() => expect(pedidosSolicitudes).toHaveLength(1));
    expect(pedidosSolicitudes[0]?.searchParams.get('estado')).toBe('buscando');
    expect(screen.getByText('Mostrando 1 de 1 solicitudes')).toBeInTheDocument();
    expect(screen.getByText('3 emitidas · 2 vigentes')).toBeInTheDocument();
  });

  it('vuelve a consultar al cambiar el filtro de estado', async () => {
    const pedidos = instalarViajes((url) => {
      if (url.searchParams.get('estado') === 'finalizado') {
        return {
          cuerpo: {
            viajes: [
              crearViaje('00000000-0000-4000-8000-000000000903', {
                estado: 'finalizado',
                origen: { ...ORIGEN, direccion: 'Origen del viaje finalizado' }
              })
            ],
            siguienteCursor: null,
            total: 1
          }
        };
      }
      return { cuerpo: { viajes: [], siguienteCursor: null, total: 0 } };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No hay viajes activos')).toBeInTheDocument();

    await usuario.selectOptions(screen.getByLabelText('Estado del viaje'), 'finalizado');

    expect(await screen.findByText(/Origen del viaje finalizado/)).toBeInTheDocument();
    expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('finalizado');
    expect(screen.getByText('Mostrando 1 de 1 viajes')).toBeInTheDocument();
  });

  it('valida el UUID del cliente y no consulta con un valor inválido', async () => {
    instalarViajes(() => ({
      cuerpo: { viajes: [], siguienteCursor: null, total: 0 }
    }));
    const pedidosSolicitudes = instalarSolicitudes(() => ({
      cuerpo: { solicitudes: [], siguienteCursor: null, total: 0 }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('tab', { name: 'Solicitudes' }));
    expect(await screen.findByText('No hay solicitudes en búsqueda')).toBeInTheDocument();
    const pedidosIniciales = pedidosSolicitudes.length;

    const cliente = screen.getByLabelText('Usuario cliente (UUID, opcional)');
    await usuario.type(cliente, 'no-es-un-uuid');

    expect(await screen.findByText(/Ingresá un UUID válido/)).toBeInTheDocument();
    expect(cliente).toHaveAttribute('aria-invalid', 'true');
    expect(pedidosSolicitudes).toHaveLength(pedidosIniciales);
    expect(pedidosSolicitudes.some((url) => url.toString().includes('no-es-un-uuid'))).toBe(false);
  });

  it('carga la página siguiente con el cursor sin duplicar tarjetas', async () => {
    const primera = crearViaje('00000000-0000-4000-8000-000000000904', {
      origen: { ...ORIGEN, direccion: 'Origen de la primera página' }
    });
    const segunda = crearViaje('00000000-0000-4000-8000-000000000905', {
      origen: { ...ORIGEN, direccion: 'Origen de la segunda página' }
    });

    const pedidos = instalarViajes((url) => {
      if (url.searchParams.get('cursor') === '20') {
        return {
          cuerpo: { viajes: [segunda], siguienteCursor: null, total: 2 }
        };
      }
      return {
        cuerpo: { viajes: [primera], siguienteCursor: '20', total: 2 }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText(/Origen de la primera página/)).toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 de 2 viajes')).toBeInTheDocument();
    expect(screen.queryByText(/Origen de la segunda página/)).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText(/Origen de la segunda página/)).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '20')).toBe(true);
    expect(screen.getByText('Mostrando 2 de 2 viajes')).toBeInTheDocument();
    expect(screen.getAllByText(/Origen de la primera página/)).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('muestra el estado vacío de la cola activa', async () => {
    instalarViajes(() => ({
      cuerpo: { viajes: [], siguienteCursor: null, total: 0 }
    }));

    renderPagina();

    expect(await screen.findByText('No hay viajes activos')).toBeInTheDocument();
    expect(
      screen.getByText(/Cuando un viaje esté asignado, arribado o en curso/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('muestra el error del backend y reintenta la consulta', async () => {
    let intentos = 0;
    instalarViajes(() => {
      intentos += 1;
      if (intentos === 1) {
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'La cola de viajes no está disponible.',
              requestId: 'req-operador-500'
            }
          }
        };
      }
      return {
        cuerpo: {
          viajes: [
            crearViaje('00000000-0000-4000-8000-000000000906', {
              origen: { ...ORIGEN, direccion: 'Origen recuperado' }
            })
          ],
          siguienteCursor: null,
          total: 1
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos cargar los viajes')).toBeInTheDocument();
    expect(screen.getByText('La cola de viajes no está disponible.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-operador-500')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(/Origen recuperado/)).toBeInTheDocument();
    expect(screen.queryByText('No pudimos cargar los viajes')).not.toBeInTheDocument();
    expect(intentos).toBe(2);
  });

  it('no renderiza datos privados ajenos a la vista pública', async () => {
    const viajeConCamposExtra = {
      ...crearViaje('00000000-0000-4000-8000-000000000907', {
        origen: { ...ORIGEN, direccion: 'Origen público' }
      }),
      email: 'privado@taxii.test',
      nombre: 'Nombre Privado',
      telefono: '+54 11 5555-0000',
      codigoVerificacion: 'hash-super-secreto',
      token: 'token-secreto'
    } as Viaje;

    instalarViajes(() => ({
      cuerpo: {
        viajes: [viajeConCamposExtra],
        siguienteCursor: null,
        total: 1
      }
    }));

    renderPagina();

    expect(await screen.findByText(/Origen público/)).toBeInTheDocument();
    const texto = document.body.textContent ?? '';
    for (const privado of [
      'privado@taxii.test',
      'Nombre Privado',
      '+54 11 5555-0000',
      'hash-super-secreto',
      'token-secreto'
    ]) {
      expect(texto).not.toContain(privado);
    }
  });

  it('expone pestañas accesibles y permite navegar con el teclado', async () => {
    instalarViajes(() => ({
      cuerpo: { viajes: [], siguienteCursor: null, total: 0 }
    }));
    instalarSolicitudes(() => ({
      cuerpo: { solicitudes: [], siguienteCursor: null, total: 0 }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    const tabViajes = screen.getByRole('tab', { name: 'Viajes' });
    const tabSolicitudes = screen.getByRole('tab', { name: 'Solicitudes' });

    expect(screen.getByRole('tablist', { name: 'Colas de operación' })).toBeInTheDocument();
    expect(tabViajes).toHaveAttribute('aria-selected', 'true');
    expect(tabSolicitudes).toHaveAttribute('aria-selected', 'false');
    expect(tabViajes).toHaveAttribute('aria-controls', 'panel-viajes');

    const panelViajes = screen.getByRole('tabpanel');
    expect(panelViajes).toHaveAttribute('id', 'panel-viajes');
    expect(panelViajes).toHaveAttribute('aria-labelledby', 'pestana-viajes');

    tabViajes.focus();
    await usuario.keyboard('{ArrowRight}');

    await waitFor(() => expect(tabSolicitudes).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(document.activeElement).toBe(tabSolicitudes));

    await waitFor(() =>
      expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-solicitudes')
    );
    const panelSolicitudes = screen.getByRole('tabpanel');
    expect(panelSolicitudes).toHaveAttribute('aria-labelledby', 'pestana-solicitudes');

    const limpiar = within(panelSolicitudes).getByRole('button', { name: 'Limpiar filtros' });
    expect(limpiar).toBeInTheDocument();
  });
});
