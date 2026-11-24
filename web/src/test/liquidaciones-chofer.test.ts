import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import type { LineaLiquidacion, Liquidacion } from '$lib/features/tarifas/gestion/tipos.js';
import {
  CONDUCTOR_LIQUIDACION_ID,
  LIQUIDACION_A,
  LIQUIDACION_B,
  OPERADOR_LIQUIDACION_ID,
  crearLineaLiquidacion,
  crearLiquidacion
} from './fixtures/liquidaciones.js';
import DetalleLiquidacionChoferHarness from './DetalleLiquidacionChoferHarness.svelte';
import LiquidacionesChoferHarness from './LiquidacionesChoferHarness.svelte';
import { establecerParamsDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';

const OTRO_CONDUCTOR_ID = '99999999-9999-4999-8999-999999999999';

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

function renderLista(): void {
  render(LiquidacionesChoferHarness, { props: { cliente: crearCliente() } });
}

function renderDetalle(): void {
  render(DetalleLiquidacionChoferHarness, { props: { cliente: crearCliente() } });
}

function pagina(
  liquidaciones: Liquidacion[],
  siguienteCursor: string | null = null,
  total = liquidaciones.length
): Record<string, unknown> {
  return { liquidaciones, siguienteCursor, total };
}

function instalarMisLiquidaciones(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/tarifas/me/liquidaciones', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      const { cuerpo, estado = 200 } = responder(url);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return pedidos;
}

function instalarDetalle(responder: (liquidacionId: string) => RespuestaMsw): string[] {
  const ids: string[] = [];
  servidor.use(
    http.get('*/api/tarifas/liquidaciones/:liquidacionId', ({ params }) => {
      const id = String(params.liquidacionId);
      ids.push(id);
      const { cuerpo, estado = 200 } = responder(id);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return ids;
}

/** Liquidación ya cobrada: el pago simulado sólo deja referencia y fechas. */
function crearLiquidada(overrides: Partial<Liquidacion> = {}): Liquidacion {
  const id = overrides.id ?? LIQUIDACION_A;
  return crearLiquidacion({
    estado: 'liquidada',
    referencia: `sim-liq-${id}`,
    liquidadaEn: '2026-11-22T10:00:00.000Z',
    liquidadaPor: OPERADOR_LIQUIDACION_ID,
    actualizadoEn: '2026-11-22T10:00:00.000Z',
    ...overrides
  });
}

/** Una `<time>` con el valor ISO esperado; los `<title>` no cuentan. */
function tieneFecha(elemento: HTMLElement, valor: string): boolean {
  return elemento.querySelector(`time[datetime="${valor}"]`) !== null;
}

function textoVisible(): string {
  return document.body.textContent ?? '';
}

afterEach(() => {
  establecerParamsDePrueba({});
});

describe('mis liquidaciones del chofer', () => {
  it('lista sólo las propias con período, estado, importes y referencia', async () => {
    const pendiente = crearLiquidacion();
    const pagada = crearLiquidada({
      id: LIQUIDACION_B,
      desde: '2026-10-01',
      hasta: '2026-10-31',
      creadoEn: '2026-10-31T12:00:00.000Z',
      totalBruto: 1000,
      comision: 200,
      totalNeto: 800,
      cantidadOrdenes: 3
    });

    const pedidos = instalarMisLiquidaciones(() => ({ cuerpo: pagina([pendiente, pagada]) }));

    renderLista();

    expect(await screen.findByText('Mostrando 2 de 2 liquidaciones')).toBeInTheDocument();
    expect(pedidos).toHaveLength(1);

    // El conductor sale del token: la petición no lleva id ni filtros.
    const url = pedidos[0];
    expect(url?.searchParams.get('limite')).toBe('20');
    for (const clave of ['cursor', 'conductorUsuarioId', 'estado', 'desde', 'hasta']) {
      expect(url?.searchParams.has(clave)).toBe(false);
    }

    const tarjeta = screen.getByRole('article', { name: 'Liquidación #aaaaaaaa' });
    expect(within(tarjeta).getByText('Pendiente')).toBeInTheDocument();
    expect(within(tarjeta).getByText('01/11/2026 – 21/11/2026')).toBeInTheDocument();
    expect(within(tarjeta).getByText(/\$\s*2\.035,00/)).toBeInTheDocument();
    expect(within(tarjeta).getByText(/\$\s*407,00/)).toBeInTheDocument();
    expect(
      within(tarjeta).getByText(/\$\s*1\.628,00/, { selector: 'p.text-xl' })
    ).toBeInTheDocument();
    expect(within(tarjeta).getByText('Se asigna al confirmar el pago.')).toBeInTheDocument();
    expect(tieneFecha(tarjeta, pendiente.creadoEn)).toBe(true);

    const tarjetaPagada = screen.getByRole('article', { name: 'Liquidación #bbbbbbbb' });
    expect(within(tarjetaPagada).getByText('Liquidada', { selector: 'span' })).toBeInTheDocument();
    expect(within(tarjetaPagada).getByText('01/10/2026 – 31/10/2026')).toBeInTheDocument();
    expect(within(tarjetaPagada).getByText(`sim-liq-${LIQUIDACION_B}`)).toBeInTheDocument();
    expect(tieneFecha(tarjetaPagada, '2026-11-22T10:00:00.000Z')).toBe(true);

    const enlace = within(tarjeta).getByRole('link', {
      name: 'Ver detalle de la liquidación #aaaaaaaa'
    });
    expect(enlace).toHaveAttribute('href', `/chofer/liquidaciones/${LIQUIDACION_A}`);

    // Sin acciones administrativas ni filtros en la pantalla del conductor.
    expect(screen.queryByRole('button', { name: /pagar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Conductor/)).not.toBeInTheDocument();

    // Ni el id propio ni el de otro conductor se muestran en la lista.
    expect(textoVisible()).not.toContain(CONDUCTOR_LIQUIDACION_ID);
    expect(textoVisible()).not.toContain(OTRO_CONDUCTOR_ID);
  });

  it('muestra el estado vacío cuando todavía no tiene liquidaciones', async () => {
    const pedidos = instalarMisLiquidaciones(() => ({ cuerpo: pagina([]) }));

    renderLista();

    expect(await screen.findByText('Todavía no tenés liquidaciones')).toBeInTheDocument();
    const vacio = screen.getByText('Todavía no tenés liquidaciones').closest('div');
    expect(vacio).toHaveTextContent('El pago es simulado');
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    expect(pedidos).toHaveLength(1);
  });

  it('muestra el error del listado y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/tarifas/me/liquidaciones', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer tus liquidaciones.',
                requestId: 'req-mis-liquidaciones'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json(pagina([crearLiquidacion()]));
      })
    );

    const usuario = userEvent.setup();
    renderLista();

    expect(await screen.findByText('No pudimos cargar tus liquidaciones')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer tus liquidaciones.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-mis-liquidaciones')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Mostrando 1 de 1 liquidaciones')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Liquidación #aaaaaaaa' })).toBeInTheDocument();
  });

  it('pagina con el cursor, avisa si falla una página y reintenta', async () => {
    let intentosSegundaPagina = 0;
    const pedidos = instalarMisLiquidaciones((url) => {
      const cursor = url.searchParams.get('cursor');
      if (!cursor) {
        return { cuerpo: pagina([crearLiquidacion()], '1', 2) };
      }

      intentosSegundaPagina += 1;
      if (intentosSegundaPagina === 1) {
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'No pudimos leer la página.',
              requestId: 'req-pagina-2'
            }
          }
        };
      }

      return { cuerpo: pagina([crearLiquidada({ id: LIQUIDACION_B })]) };
    });

    const usuario = userEvent.setup();
    renderLista();

    expect(await screen.findByText('Mostrando 1 de 2 liquidaciones')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText('No pudimos cargar más liquidaciones.')).toBeInTheDocument();
    expect(pedidos.at(-1)?.searchParams.get('cursor')).toBe('1');

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Mostrando 2 de 2 liquidaciones')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Liquidación #bbbbbbbb' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    expect(pedidos).toHaveLength(3);
  });

  it('no ofrece pagar, crear ni filtrar desde el listado propio', async () => {
    instalarMisLiquidaciones(() => ({ cuerpo: pagina([crearLiquidada()]) }));

    renderLista();

    expect(await screen.findByText('Mostrando 1 de 1 liquidaciones')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pagar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /crear/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText('Nueva liquidación')).not.toBeInTheDocument();
  });

  it('no publica tokens, tarjeta ni campos internos de la liquidación', async () => {
    const conSecretos = {
      ...crearLiquidacion(),
      detalle: 'auditoria-interna-de-la-liquidacion',
      token: 'tok_visa_4242',
      pan: '4242424242424242',
      cvv: '123',
      otroConductorUsuarioId: OTRO_CONDUCTOR_ID
    } as Liquidacion;

    instalarMisLiquidaciones(() => ({ cuerpo: pagina([conSecretos]) }));

    renderLista();

    await screen.findByRole('article', { name: 'Liquidación #aaaaaaaa' });

    const texto = textoVisible();
    for (const secreto of [
      'auditoria-interna-de-la-liquidacion',
      'tok_visa_4242',
      '4242424242424242',
      OTRO_CONDUCTOR_ID,
      CONDUCTOR_LIQUIDACION_ID
    ]) {
      expect(texto).not.toContain(secreto);
    }
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);
  });
});

describe('detalle de una liquidación propia', () => {
  it('muestra el resumen y las líneas, sin acciones administrativas', async () => {
    establecerParamsDePrueba({ id: LIQUIDACION_A });
    const liquidacion = crearLiquidada({ cantidadOrdenes: 2 });
    const lineas = [
      crearLineaLiquidacion(),
      crearLineaLiquidacion({
        id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        ordenId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccd',
        importe: 1200,
        comision: 240,
        neto: 960
      })
    ];

    const pedidos = instalarDetalle(() => ({ cuerpo: { liquidacion, ordenes: lineas } }));

    renderDetalle();

    const titulo = await screen.findByRole('heading', { name: 'Liquidación #aaaaaaaa' });
    expect(titulo).toBeInTheDocument();
    expect(pedidos.every((id) => id === LIQUIDACION_A)).toBe(true);

    expect(screen.getByText('Liquidada', { selector: 'span' })).toBeInTheDocument();
    // En el detalle el período va precedido de "Período"; se ancla al texto exacto de la
    // descripción del resumen porque el encabezado agrega además la cantidad de órdenes.
    expect(screen.getByText('Período 01/11/2026 – 21/11/2026')).toBeInTheDocument();
    expect(screen.getByText(/no hay transferencia real/)).toBeInTheDocument();

    const resumen = screen.getByText('Bruto liquidado').closest('dl');
    expect(resumen).not.toBeNull();
    expect(resumen).toHaveTextContent(/\$\s*2\.035,00/);
    expect(resumen).toHaveTextContent(/\$\s*407,00/);
    expect(resumen).toHaveTextContent(/\$\s*1\.628,00/);
    expect(resumen).toHaveTextContent(`sim-liq-${LIQUIDACION_A}`);

    const region = await screen.findByRole('region', {
      name: 'Líneas de la liquidación #aaaaaaaa'
    });
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
    expect(within(region).getByText(/\$\s*2\.035,00/)).toBeInTheDocument();
    expect(within(region).getByText(/\$\s*407,00/)).toBeInTheDocument();
    expect(within(region).getByText(/\$\s*1\.628,00/)).toBeInTheDocument();
    expect(within(region).getByText(/\$\s*1\.200,00/)).toBeInTheDocument();
    expect(within(region).getByText(/\$\s*960,00/)).toBeInTheDocument();

    const volver = screen.getByRole('link', { name: 'Volver a mis liquidaciones' });
    expect(volver).toHaveAttribute('href', '/chofer/liquidaciones');
    expect(screen.queryByRole('button', { name: /pagar/i })).not.toBeInTheDocument();
  });

  it('explica una liquidación inexistente sin ofrecer reintentar', async () => {
    establecerParamsDePrueba({ id: LIQUIDACION_A });
    instalarDetalle(() => ({
      estado: 404,
      cuerpo: {
        error: {
          codigo: 'LIQUIDACION_NO_ENCONTRADA',
          mensaje: 'La liquidación no existe.',
          requestId: 'req-liq-404'
        }
      }
    }));

    renderDetalle();

    expect(await screen.findByText('No encontramos la liquidación')).toBeInTheDocument();
    expect(screen.getByText('La liquidación no existe.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-liq-404')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a mis liquidaciones' })).toHaveAttribute(
      'href',
      '/chofer/liquidaciones'
    );
  });

  it('distingue la liquidación de otro conductor', async () => {
    establecerParamsDePrueba({ id: LIQUIDACION_B });
    instalarDetalle(() => ({
      estado: 403,
      cuerpo: {
        error: {
          codigo: 'LIQUIDACION_AJENA',
          mensaje: 'La liquidación pertenece a otro conductor.',
          requestId: 'req-liq-403'
        }
      }
    }));

    renderDetalle();

    expect(await screen.findByText('Esta liquidación es de otro conductor')).toBeInTheDocument();
    expect(screen.getByText('La liquidación pertenece a otro conductor.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('no publica tokens, tarjeta, detalle ni identificadores ajenos', async () => {
    establecerParamsDePrueba({ id: LIQUIDACION_A });
    const liquidacionConSecretos = {
      ...crearLiquidada(),
      detalle: 'auditoria-interna-de-la-liquidacion',
      token: 'tok_visa_4242',
      pan: '4242424242424242',
      cvv: '123',
      otroConductorUsuarioId: OTRO_CONDUCTOR_ID
    } as Liquidacion;
    const lineaConSecretos = {
      ...crearLineaLiquidacion(),
      detalle: 'auditoria-interna-de-la-linea',
      token: 'tok_mastercard_5555',
      pan: '5555555555554444',
      cvv: '321'
    } as LineaLiquidacion;

    instalarDetalle(() => ({
      cuerpo: { liquidacion: liquidacionConSecretos, ordenes: [lineaConSecretos] }
    }));

    renderDetalle();

    await screen.findByRole('heading', { name: 'Liquidación #aaaaaaaa' });
    await screen.findByRole('region', { name: 'Líneas de la liquidación #aaaaaaaa' });

    const texto = textoVisible();
    for (const secreto of [
      'auditoria-interna-de-la-liquidacion',
      'auditoria-interna-de-la-linea',
      'tok_visa_4242',
      'tok_mastercard_5555',
      '4242424242424242',
      '5555555555554444',
      OTRO_CONDUCTOR_ID,
      OPERADOR_LIQUIDACION_ID,
      CONDUCTOR_LIQUIDACION_ID
    ]) {
      expect(texto).not.toContain(secreto);
    }
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);
  });
});
