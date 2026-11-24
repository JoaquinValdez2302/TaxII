import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type {
  Liquidacion,
  LiquidacionEntrada,
  OrdenCobro,
  ReintegroEntrada
} from '$lib/features/tarifas/gestion/tipos.js';
import OperadorTarifasHarness from './OperadorTarifasHarness.svelte';
import {
  CONDUCTOR_LIQUIDACION_ID,
  LIQUIDACION_A,
  OPERADOR_LIQUIDACION_ID,
  crearLineaLiquidacion,
  crearLiquidacion
} from './fixtures/liquidaciones.js';
import { servidor } from './servidor.js';

const PAGADOR_ID = '11111111-1111-4111-8111-111111111111';
const CONDUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const VIAJE_ID = '33333333-3333-4333-8333-333333333333';
const ORDEN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DESDE = '2026-11-01';
const HASTA = '2026-11-21';

function crearOrden(overrides: Partial<OrdenCobro> = {}): OrdenCobro {
  return {
    id: ORDEN_ID,
    viajeId: VIAJE_ID,
    reservaId: null,
    usuarioId: PAGADOR_ID,
    conductorUsuarioId: CONDUCTOR_ID,
    tipo: 'viaje',
    estado: 'capturada',
    importe: 2035,
    moneda: 'ARS',
    comision: 407,
    neto: 1628,
    metodoPagoId: '00000000-0000-4000-8000-000000000101',
    reglaReparto: 'partes_iguales',
    motivoEstado: null,
    capturadoEn: '2026-11-21T12:10:00.000Z',
    reintegrado: 0,
    creadoEn: '2026-11-21T12:05:00.000Z',
    actualizadoEn: '2026-11-21T12:10:00.000Z',
    ...overrides
  };
}

interface PaginaOrdenes {
  ordenes: OrdenCobro[];
  siguienteCursor: string | null;
  total: number;
}

interface PaginaLiquidaciones {
  liquidaciones: Liquidacion[];
  siguienteCursor: string | null;
  total: number;
}

interface RespuestaMsw {
  cuerpo: Record<string, unknown>;
  estado?: number;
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
  render(OperadorTarifasHarness, { props: { cliente: crearCliente() } });
}

function instalarOrdenes(responder: (url: URL) => PaginaOrdenes): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/admin/tarifas/ordenes', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      return HttpResponse.json(responder(url));
    })
  );
  return pedidos;
}

function instalarLiquidaciones(responder: (url: URL) => PaginaLiquidaciones): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/admin/tarifas/liquidaciones', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      return HttpResponse.json(responder(url));
    })
  );
  return pedidos;
}

function instalarCrear(responder: (datos: LiquidacionEntrada) => RespuestaMsw): {
  cuerpos: LiquidacionEntrada[];
  claves: (string | null)[];
} {
  const cuerpos: LiquidacionEntrada[] = [];
  const claves: (string | null)[] = [];

  servidor.use(
    http.post('*/api/admin/tarifas/liquidaciones', async ({ request }) => {
      const cuerpo = (await request.json()) as LiquidacionEntrada;
      cuerpos.push(cuerpo);
      claves.push(request.headers.get('Idempotency-Key'));
      const { cuerpo: respuesta, estado = 201 } = responder(cuerpo);
      return HttpResponse.json(respuesta, { status: estado });
    })
  );

  return { cuerpos, claves };
}

function instalarPago(responder: (liquidacionId: string) => RespuestaMsw): {
  ids: string[];
  claves: (string | null)[];
} {
  const ids: string[] = [];
  const claves: (string | null)[] = [];

  servidor.use(
    http.post('*/api/admin/tarifas/liquidaciones/:liquidacionId/pago', ({ request, params }) => {
      const id = String(params.liquidacionId);
      ids.push(id);
      claves.push(request.headers.get('Idempotency-Key'));
      const { cuerpo, estado = 200 } = responder(id);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );

  return { ids, claves };
}

async function abrirLiquidaciones(
  usuario: ReturnType<typeof userEvent.setup>
): Promise<HTMLElement> {
  await usuario.click(screen.getByRole('tab', { name: 'Liquidaciones' }));
  return screen.findByRole('tabpanel', { name: 'Liquidaciones' });
}

async function completarLiquidacion(
  usuario: ReturnType<typeof userEvent.setup>
): Promise<HTMLElement> {
  const formulario = await screen.findByRole('form', { name: 'Nueva liquidación' });
  await usuario.type(
    within(formulario).getByLabelText('Conductor (UUID)'),
    CONDUCTOR_LIQUIDACION_ID
  );
  await usuario.type(
    within(formulario).getByLabelText('Desde del período a liquidar (AAAA-MM-DD)'),
    DESDE
  );
  await usuario.type(
    within(formulario).getByLabelText('Hasta del período a liquidar (AAAA-MM-DD)'),
    HASTA
  );
  return formulario;
}

describe('tarifas del operador', () => {
  it('muestra las órdenes por defecto, sin parámetros ni consultar liquidaciones', async () => {
    const pedidosOrdenes = instalarOrdenes(() => ({
      ordenes: [],
      siguienteCursor: null,
      total: 0
    }));
    const pedidosLiquidaciones = instalarLiquidaciones(() => ({
      liquidaciones: [],
      siguienteCursor: null,
      total: 0
    }));

    renderPagina();

    expect(
      await screen.findByRole('heading', { name: 'Tarifas y liquidaciones' })
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Órdenes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Liquidaciones' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
    expect(screen.queryByRole('tab', { name: 'Parámetros' })).not.toBeInTheDocument();

    expect(await screen.findByText('Todavía no hay órdenes registradas')).toBeInTheDocument();
    await waitFor(() => expect(pedidosOrdenes).toHaveLength(1));
    expect(pedidosLiquidaciones).toHaveLength(0);
    expect(pedidosOrdenes[0]?.searchParams.get('limite')).toBe('20');
    expect(screen.queryByText(/Nueva versión de los parámetros/)).not.toBeInTheDocument();
  });

  it('permite registrar un reintegro con las mismas validaciones que el administrador', async () => {
    let orden = crearOrden();
    instalarOrdenes(() => ({ ordenes: [orden], siguienteCursor: null, total: 1 }));

    const cuerpos: ReintegroEntrada[] = [];
    const claves: (string | null)[] = [];
    servidor.use(
      http.post('*/api/admin/tarifas/ordenes/:ordenId/reintegros', async ({ request }) => {
        const cuerpo = (await request.json()) as ReintegroEntrada;
        cuerpos.push(cuerpo);
        claves.push(request.headers.get('Idempotency-Key'));
        orden = {
          ...orden,
          estado: 'reintegrada_parcial',
          reintegrado: cuerpo.importe,
          actualizadoEn: '2026-11-21T12:30:00.000Z'
        };
        return HttpResponse.json(
          {
            orden,
            operacion: {
              id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
              ordenId: ORDEN_ID,
              tipo: 'reintegro',
              estado: 'reintegrada',
              importe: cuerpo.importe,
              moneda: 'ARS',
              referencia: 'sim-ref-eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
              ocurridoEn: '2026-11-21T12:30:00.000Z'
            }
          },
          { status: 201 }
        );
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const tarjeta = await screen.findByRole('article', { name: 'Orden #aaaaaaaa' });

    await usuario.click(
      within(tarjeta).getByRole('button', { name: 'Reintegrar la orden #aaaaaaaa' })
    );
    const formulario = await within(tarjeta).findByRole('form', {
      name: 'Registrar reintegro'
    });
    await usuario.type(within(formulario).getByLabelText('Importe a reintegrar'), '10');
    await usuario.type(
      within(formulario).getByLabelText('Motivo del reintegro'),
      'Devolución parcial al pasajero.'
    );
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));

    expect(await screen.findByText(/Reintegro registrado\./)).toBeInTheDocument();
    expect(cuerpos).toEqual([{ importe: 10, motivo: 'Devolución parcial al pasajero.' }]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    await waitFor(() => expect(within(tarjeta).getByText('Reintegro parcial')).toBeInTheDocument());
  });

  it('expone el alta y el historial de liquidaciones al cambiar de pestaña', async () => {
    let liquidaciones: Liquidacion[] = [];
    const pedidosLiquidaciones = instalarLiquidaciones(() => ({
      liquidaciones,
      siguienteCursor: null,
      total: liquidaciones.length
    }));
    const { cuerpos, claves } = instalarCrear((datos) => {
      const liquidacion = crearLiquidacion({ ...datos });
      const ordenes = [crearLineaLiquidacion()];
      liquidaciones = [liquidacion];
      return { estado: 201, cuerpo: { liquidacion, ordenes, creada: true } };
    });

    const usuario = userEvent.setup();
    renderPagina();
    await screen.findByText('Todavía no hay órdenes registradas');
    expect(pedidosLiquidaciones).toHaveLength(0);

    const panel = await abrirLiquidaciones(usuario);
    expect(await within(panel).findByText('Nueva liquidación')).toBeInTheDocument();
    expect(
      await within(panel).findByText('Todavía no hay liquidaciones registradas')
    ).toBeInTheDocument();

    const formulario = await completarLiquidacion(usuario);
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear liquidación' }));

    expect(await screen.findByText('Liquidación creada con 1 orden incluida.')).toBeInTheDocument();
    expect(cuerpos).toEqual([
      { conductorUsuarioId: CONDUCTOR_LIQUIDACION_ID, desde: DESDE, hasta: HASTA }
    ]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(
      await within(panel).findByRole('article', { name: 'Liquidación #aaaaaaaa' })
    ).toBeInTheDocument();
  });

  it('permite pagar una liquidación pendiente sin transferencia real', async () => {
    let liquidacion = crearLiquidacion();
    instalarLiquidaciones(() => ({
      liquidaciones: [liquidacion],
      siguienteCursor: null,
      total: 1
    }));
    const { ids } = instalarPago((id) => {
      liquidacion = {
        ...liquidacion,
        id,
        estado: 'liquidada',
        referencia: `sim-liq-${id}`,
        liquidadaEn: '2026-11-22T10:00:00.000Z',
        liquidadaPor: OPERADOR_LIQUIDACION_ID,
        actualizadoEn: '2026-11-22T10:00:00.000Z'
      };
      return { cuerpo: { liquidacion } };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    const tarjeta = await within(panel).findByRole('article', {
      name: 'Liquidación #aaaaaaaa'
    });

    await usuario.click(
      within(tarjeta).getByRole('button', { name: 'Pagar la liquidación #aaaaaaaa' })
    );
    const grupo = await within(tarjeta).findByRole('group', {
      name: 'Confirmar pago de la liquidación #aaaaaaaa'
    });
    await usuario.click(within(grupo).getByRole('button', { name: 'Confirmar pago' }));

    await waitFor(() =>
      expect(within(tarjeta).getByText('Liquidada', { selector: 'span' })).toBeInTheDocument()
    );
    expect(within(tarjeta).getByText(`sim-liq-${LIQUIDACION_A}`)).toBeInTheDocument();
    expect(ids).toEqual([LIQUIDACION_A]);
    expect(
      within(tarjeta).queryByRole('button', { name: 'Pagar la liquidación #aaaaaaaa' })
    ).not.toBeInTheDocument();
  });
});
