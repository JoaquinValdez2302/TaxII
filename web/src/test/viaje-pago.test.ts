import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoSse } from '$lib/api/sse.js';
import { CLAVE_ORDENES_VIAJE } from '$lib/features/tarifas/queries.js';
import type {
  MetodoPago,
  OrdenCobro,
  RespuestaOrdenesViaje,
  TarifaViaje
} from '$lib/features/tarifas/tipos.js';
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
const USUARIO_ID = '00000000-0000-4000-8000-000000000001';
const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
const VEHICULO_ID = '00000000-0000-4000-8000-000000000010';
const ORDEN_ID = '00000000-0000-4000-8000-000000000201';
const METODO_VISA_ID = '00000000-0000-4000-8000-000000000101';
const METODO_MASTERCARD_ID = '00000000-0000-4000-8000-000000000102';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' };

function crearViaje(overrides: Partial<Viaje> = {}): Viaje {
  return {
    id: VIAJE_ID,
    solicitudId: SOLICITUD_ID,
    clienteUsuarioId: USUARIO_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    vehiculoId: VEHICULO_ID,
    origen: ORIGEN,
    destino: DESTINO,
    estado: 'finalizado',
    estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
    recorrido: { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null },
    capacidadPasajeros: 4,
    codigoEmitido: true,
    inicioBloqueado: false,
    arribadoEn: '2026-01-01T10:02:00.000Z',
    iniciadoEn: '2026-01-01T10:03:00.000Z',
    finalizadoEn: '2026-01-01T10:30:00.000Z',
    canceladoEn: null,
    canceladoPor: null,
    motivoCancelacion: null,
    cargoCancelacion: null,
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:30:00.000Z',
    ...overrides
  };
}

function crearMetodo(overrides: Partial<MetodoPago> = {}): MetodoPago {
  return {
    id: METODO_VISA_ID,
    tipo: 'tarjeta_simulada',
    marca: 'visa',
    ultimos4: '4242',
    alias: null,
    predeterminado: false,
    estado: 'activo',
    creadoEn: '2026-11-21T12:00:00.000Z',
    actualizadoEn: '2026-11-21T12:00:00.000Z',
    ...overrides
  };
}

const VISA_PREDETERMINADA = crearMetodo({ alias: 'Personal', predeterminado: true });
const MASTERCARD = crearMetodo({
  id: METODO_MASTERCARD_ID,
  marca: 'mastercard',
  ultimos4: '5555'
});

function crearOrden(overrides: Partial<OrdenCobro> = {}): OrdenCobro {
  return {
    id: ORDEN_ID,
    viajeId: VIAJE_ID,
    reservaId: null,
    usuarioId: USUARIO_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    tipo: 'viaje',
    estado: 'pendiente',
    importe: 2035,
    moneda: 'ARS',
    comision: null,
    neto: null,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    motivoEstado: null,
    capturadoEn: null,
    reintegrado: 0,
    creadoEn: '2026-01-01T10:30:00.000Z',
    actualizadoEn: '2026-01-01T10:30:00.000Z',
    ...overrides
  };
}

function crearTarifa(overrides: Partial<TarifaViaje> = {}): TarifaViaje {
  return {
    importe: 2035,
    moneda: 'ARS',
    reglaReparto: 'partes_iguales',
    versionParametros: 1,
    cantidadPasajeros: 1,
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

function instalarOrdenes(obtener: () => RespuestaOrdenesViaje): void {
  servidor.use(http.get(`*/api/tarifas/viajes/${VIAJE_ID}`, () => HttpResponse.json(obtener())));
}

function instalarMetodos(obtener: () => MetodoPago[]): void {
  servidor.use(
    http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos: obtener() }))
  );
}

function respuestasConOrdenes(
  ordenes: OrdenCobro[],
  tarifa = crearTarifa()
): RespuestaOrdenesViaje {
  return { viajeId: VIAJE_ID, tarifa, ordenes };
}

function renderPagina(cliente: QueryClient = crearCliente()): void {
  render(ViajePageHarness, { props: { cliente } });
}

function zonaTarifa(): HTMLElement {
  return screen.getByRole('region', { name: 'Tarifa del viaje' });
}

function emitir(evento: string, datos: unknown, id?: string): void {
  sseMock.opciones?.onEvento({ evento, datos, id });
}

async function esperarSuscripcion(): Promise<void> {
  await waitFor(() => expect(sseMock.opciones).not.toBeNull());
}

describe('pago del viaje del pasajero', () => {
  beforeEach(() => {
    sseMock.opciones = null;
    sseMock.llamadas = 0;
    establecerParamsDePrueba({ id: VIAJE_ID });
    establecerRutaDePrueba('/pasajero/viaje/[id]');
  });

  it('no muestra la tarifa en un viaje activo sin órdenes', async () => {
    instalarViaje(crearViaje({ estado: 'asignado', finalizadoEn: null, recorrido: null }));

    let pedidos = 0;
    servidor.use(
      http.get(`*/api/tarifas/viajes/${VIAJE_ID}`, () => {
        pedidos += 1;
        return HttpResponse.json(
          {
            error: {
              codigo: 'ORDEN_NO_ENCONTRADA',
              mensaje: 'El viaje no tiene órdenes de cobro.',
              requestId: 'req-orden-404'
            }
          },
          { status: 404 }
        );
      })
    );

    renderPagina();

    await screen.findByText('Resumen');
    await waitFor(() => expect(pedidos).toBe(1));
    expect(screen.queryByText('Tarifa del viaje')).not.toBeInTheDocument();
    expect(screen.queryByText('No se generó un cargo para este viaje.')).not.toBeInTheDocument();
  });

  it('muestra la orden pendiente sin método y enlaza a agregar uno', async () => {
    instalarViaje(crearViaje());
    instalarOrdenes(() => respuestasConOrdenes([crearOrden({ motivoEstado: 'SIN_METODO_PAGO' })]));
    instalarMetodos(() => []);

    renderPagina();

    await screen.findByRole('heading', { name: 'Tarifa del viaje' });
    const zona = zonaTarifa();

    expect(within(zona).getByText('Pendiente')).toBeInTheDocument();
    expect(within(zona).getByText('Sin método de pago')).toBeInTheDocument();
    expect(within(zona).getByText('Partes iguales entre pasajeros')).toBeInTheDocument();
    expect(within(zona).getByText(/versión 1/)).toBeInTheDocument();
    expect(within(zona).getAllByText(/\$\s*2\.035,00/).length).toBeGreaterThan(0);

    expect(await within(zona).findByText('No tenés un método de pago activo')).toBeInTheDocument();
    expect(within(zona).getByRole('link', { name: 'Agregar método de pago' })).toHaveAttribute(
      'href',
      '/pasajero/pagos'
    );
  });

  it('paga con el método elegido, envía la clave y actualiza la orden', async () => {
    instalarViaje(crearViaje());

    let actual = crearOrden();
    const capturada = crearOrden({
      estado: 'capturada',
      comision: 407,
      neto: 1628,
      metodoPagoId: METODO_MASTERCARD_ID,
      capturadoEn: '2026-01-01T10:31:00.000Z',
      actualizadoEn: '2026-01-01T10:31:00.000Z'
    });

    instalarOrdenes(() => respuestasConOrdenes([actual]));
    instalarMetodos(() => [VISA_PREDETERMINADA, MASTERCARD]);

    let cuerpo: unknown = null;
    let clave: string | null = null;
    servidor.use(
      http.post(`*/api/tarifas/me/ordenes/${ORDEN_ID}/pago`, async ({ request }) => {
        cuerpo = await request.json();
        clave = request.headers.get('Idempotency-Key');
        actual = capturada;
        return HttpResponse.json({ orden: capturada });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    const selector = await screen.findByLabelText('Método de pago');
    await usuario.selectOptions(selector, METODO_MASTERCARD_ID);
    await usuario.click(screen.getByRole('button', { name: 'Pagar' }));

    expect(await screen.findByText('Pago confirmado.')).toBeInTheDocument();
    expect(await screen.findByText('Pagada')).toBeInTheDocument();
    expect(cuerpo).toEqual({ metodoPagoId: METODO_MASTERCARD_ID });
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(screen.queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Método de pago')).not.toBeInTheDocument();
  });

  it('muestra el rechazo, conserva la clave y permite reintentar', async () => {
    instalarViaje(crearViaje());

    let actual = crearOrden();
    instalarOrdenes(() => respuestasConOrdenes([actual]));
    instalarMetodos(() => [VISA_PREDETERMINADA]);

    const claves: (string | null)[] = [];
    let intentos = 0;
    servidor.use(
      http.post(`*/api/tarifas/me/ordenes/${ORDEN_ID}/pago`, ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        intentos += 1;
        if (intentos === 1) {
          actual = crearOrden({ motivoEstado: 'PAGO_RECHAZADO' });
          return HttpResponse.json(
            {
              error: {
                codigo: 'PAGO_RECHAZADO',
                mensaje: 'El pago fue rechazado. La orden sigue pendiente para reintentar.',
                detalles: [{ campo: 'pago', mensaje: 'La tarjeta simulada rechazó el cobro.' }],
                requestId: 'req-402'
              }
            },
            { status: 402 }
          );
        }
        actual = crearOrden({
          estado: 'capturada',
          comision: 407,
          neto: 1628,
          metodoPagoId: METODO_VISA_ID,
          capturadoEn: '2026-01-01T10:31:00.000Z',
          actualizadoEn: '2026-01-01T10:31:00.000Z'
        });
        return HttpResponse.json({ orden: actual });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Pagar' }));

    expect(
      await screen.findByText(
        'Pago rechazado; la orden sigue pendiente. Podés reintentar con otro método.'
      )
    ).toBeInTheDocument();
    expect(await screen.findByText('Pago rechazado')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pagar' })).toBeEnabled());
    await usuario.click(screen.getByRole('button', { name: 'Pagar' }));

    await waitFor(() => expect(claves).toHaveLength(2));
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(claves[1]).toBe(claves[0]);
    expect(await screen.findByText('Pagada')).toBeInTheDocument();
  });

  it('muestra el error de captura y deja la orden autorizada', async () => {
    instalarViaje(crearViaje());

    let actual = crearOrden();
    instalarOrdenes(() => respuestasConOrdenes([actual]));
    instalarMetodos(() => [VISA_PREDETERMINADA]);

    servidor.use(
      http.post(`*/api/tarifas/me/ordenes/${ORDEN_ID}/pago`, () => {
        actual = crearOrden({
          estado: 'autorizada',
          motivoEstado: 'CAPTURA_NO_DISPONIBLE',
          metodoPagoId: METODO_VISA_ID
        });
        return HttpResponse.json(
          {
            error: {
              codigo: 'PAGO_NO_CAPTURADO',
              mensaje: 'La autorización se registró pero la captura no se pudo completar.',
              detalles: [{ campo: 'pago', mensaje: 'La pasarela no confirmó la captura.' }],
              requestId: 'req-502'
            }
          },
          { status: 502 }
        );
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Pagar' }));

    expect(
      await screen.findByText('La autorización se registró pero la captura no se pudo completar.')
    ).toBeInTheDocument();
    expect(await screen.findByText('Autorizada')).toBeInTheDocument();
    expect(screen.getByText('Captura no disponible')).toBeInTheDocument();
    expect(screen.getByText(/No vuelvas a pagar/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
  });

  it('no muestra el formulario en una orden ya capturada', async () => {
    instalarViaje(crearViaje());
    instalarOrdenes(() =>
      respuestasConOrdenes([
        crearOrden({
          estado: 'capturada',
          comision: 407,
          neto: 1628,
          metodoPagoId: METODO_VISA_ID,
          capturadoEn: '2026-01-01T10:31:00.000Z'
        })
      ])
    );

    renderPagina();

    expect(await screen.findByText('Pagada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Método de pago')).not.toBeInTheDocument();
  });

  it('rotula el cargo de cancelación', async () => {
    instalarViaje(
      crearViaje({
        estado: 'cancelado',
        finalizadoEn: null,
        canceladoEn: '2026-01-01T10:05:00.000Z',
        canceladoPor: 'cliente',
        motivoCancelacion: 'Cambié de planes'
      })
    );

    instalarOrdenes(() =>
      respuestasConOrdenes(
        [
          crearOrden({
            tipo: 'cancelacion',
            conductorUsuarioId: null,
            motivoEstado: 'SIN_METODO_PAGO',
            importe: 605,
            creadoEn: '2026-01-01T10:05:00.000Z'
          })
        ],
        crearTarifa({ importe: 605 })
      )
    );
    instalarMetodos(() => []);

    renderPagina();

    const zona = await screen.findByRole('region', { name: 'Tarifa del viaje' });
    expect(within(zona).getByText('Cancelación')).toBeInTheDocument();
    expect(within(zona).queryByText('Cargo por cancelación')).not.toBeInTheDocument();
    expect(within(zona).getAllByText(/\$\s*605,00/).length).toBeGreaterThan(0);
    expect(within(zona).getByText('Pendiente')).toBeInTheDocument();
  });

  it('refresca las órdenes cuando el viaje finaliza por SSE', async () => {
    instalarViaje(crearViaje({ estado: 'en_curso', finalizadoEn: null }));

    let finalizado = false;
    servidor.use(
      http.get(`*/api/tarifas/viajes/${VIAJE_ID}`, () => {
        if (!finalizado) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ORDEN_NO_ENCONTRADA',
                mensaje: 'El viaje no tiene órdenes de cobro.',
                requestId: 'req-orden-404'
              }
            },
            { status: 404 }
          );
        }
        return HttpResponse.json(
          respuestasConOrdenes([
            crearOrden({
              estado: 'capturada',
              comision: 407,
              neto: 1628,
              metodoPagoId: METODO_VISA_ID,
              capturadoEn: '2026-01-01T10:30:00.000Z'
            })
          ])
        );
      })
    );

    const cliente = crearCliente();
    renderPagina(cliente);

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    // La consulta de órdenes del viaje tiene que haber terminado antes de emitir: si
    // sigue en vuelo, el refetch por la transición se coalesce con esa respuesta y el
    // cargo nunca llega a pintarse.
    await waitFor(() =>
      expect(cliente.getQueryState(CLAVE_ORDENES_VIAJE(VIAJE_ID))?.status).toBe('success')
    );
    expect(screen.queryByText('Tarifa del viaje')).not.toBeInTheDocument();

    finalizado = true;
    emitir('viaje_finalizado', {
      viajeId: VIAJE_ID,
      secuencia: 4,
      tipo: 'viaje_finalizado',
      estadoAnterior: 'en_curso',
      estadoNuevo: 'finalizado',
      motivo: null,
      creadoEn: '2026-01-01T10:30:00.000Z',
      recorrido: { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null }
    });

    expect(await screen.findByRole('heading', { name: 'Tarifa del viaje' })).toBeInTheDocument();
    expect(await screen.findByText('Pagada')).toBeInTheDocument();
  });

  it('no expone tokens, PAN, CVV ni identificadores del pagador', async () => {
    instalarViaje(crearViaje());
    instalarOrdenes(() => respuestasConOrdenes([crearOrden()]));
    instalarMetodos(() => [VISA_PREDETERMINADA, MASTERCARD]);

    renderPagina();

    const zona = await screen.findByRole('region', { name: 'Tarifa del viaje' });
    const texto = zona.textContent ?? '';

    expect(texto).not.toContain('tok_visa_4242');
    expect(texto).not.toContain('tok_mastercard_5555');
    expect(texto).not.toContain(USUARIO_ID);
    expect(texto).not.toContain(CONDUCTOR_ID);
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);
    expect(texto).not.toContain('detalle');
  });
});
