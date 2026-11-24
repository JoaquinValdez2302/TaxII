import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OperacionPago,
  OrdenCobro,
  ParametrosTarifarios,
  ParametrosTarifariosEntrada,
  ReintegroEntrada
} from '$lib/features/tarifas/gestion/tipos.js';
import AdminTarifasHarness from './AdminTarifasHarness.svelte';
import { servidor } from './servidor.js';

const USUARIO_ID = '11111111-1111-4111-8111-111111111111';
const CONDUCTOR_ID = '22222222-2222-4222-8222-222222222222';
const VIAJE_ID = '33333333-3333-4333-8333-333333333333';
const ORDEN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORDEN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORDEN_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ORDEN_D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function crearParametros(overrides: Partial<ParametrosTarifarios> = {}): ParametrosTarifarios {
  return {
    id: '00000000-0000-4000-8000-000000000701',
    version: 1,
    vigenteDesde: '2026-11-21T12:00:00.000Z',
    vigenteHasta: null,
    moneda: 'ARS',
    comisionPct: 20,
    cargoCancelacion: { base: 500, porKm: 50, maximo: 3000 },
    viaje: { base: 800, minimo: 800, porKm: 300, porMinuto: 50 },
    creadoEn: '2026-11-21T12:00:00.000Z',
    creadoPor: null,
    ...overrides
  };
}

function crearOrden(overrides: Partial<OrdenCobro> = {}): OrdenCobro {
  return {
    id: ORDEN_A,
    viajeId: VIAJE_ID,
    reservaId: null,
    usuarioId: USUARIO_ID,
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

function crearOperacion(overrides: Partial<OperacionPago> = {}): OperacionPago {
  return {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    ordenId: ORDEN_A,
    tipo: 'reintegro',
    estado: 'reintegrada',
    importe: 10,
    moneda: 'ARS',
    referencia: 'sim-ref-eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    ocurridoEn: '2026-11-21T12:30:00.000Z',
    ...overrides
  };
}

interface PaginaOrdenes {
  ordenes: OrdenCobro[];
  siguienteCursor: string | null;
  total: number;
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
  render(AdminTarifasHarness, { props: { cliente: crearCliente() } });
}

function instalarParametros(inicial: ParametrosTarifarios): () => ParametrosTarifarios {
  const parametros = inicial;
  servidor.use(http.get('*/api/admin/tarifas/parametros', () => HttpResponse.json({ parametros })));
  return () => parametros;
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

type ResultadoReintegro =
  | { exito: true; orden: OrdenCobro; operacion: OperacionPago }
  | { exito: false; estado: number; codigo: string; mensaje: string };

function instalarReintegros(
  responder: (datos: { ordenId: string; cuerpo: ReintegroEntrada }) => ResultadoReintegro
): { cuerpos: ReintegroEntrada[]; claves: (string | null)[] } {
  const cuerpos: ReintegroEntrada[] = [];
  const claves: (string | null)[] = [];

  servidor.use(
    http.post('*/api/admin/tarifas/ordenes/:ordenId/reintegros', async ({ request, params }) => {
      const cuerpo = (await request.json()) as ReintegroEntrada;
      cuerpos.push(cuerpo);
      claves.push(request.headers.get('Idempotency-Key'));

      const resultado = responder({ ordenId: String(params.ordenId), cuerpo });
      if (resultado.exito) {
        return HttpResponse.json(
          { orden: resultado.orden, operacion: resultado.operacion },
          { status: 201 }
        );
      }

      return HttpResponse.json(
        {
          error: {
            codigo: resultado.codigo,
            mensaje: resultado.mensaje,
            requestId: 'req-reintegro'
          }
        },
        { status: resultado.estado }
      );
    })
  );

  return { cuerpos, claves };
}

async function abrirFormularioParametros(): Promise<HTMLElement> {
  await screen.findByRole('heading', { name: 'Versión 1' });
  return screen.getByRole('form', { name: 'Nueva versión de los parámetros' });
}

async function abrirOrdenes(usuario: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await usuario.click(screen.getByRole('tab', { name: 'Órdenes' }));
  return screen.findByRole('tabpanel', { name: 'Órdenes' });
}

async function confirmarNuevaVersion(usuario: ReturnType<typeof userEvent.setup>): Promise<void> {
  const grupo = await screen.findByRole('group', { name: 'Confirmar nueva versión' });
  await usuario.click(within(grupo).getByRole('button', { name: 'Confirmar y crear versión' }));
}

async function abrirReintegro(
  usuario: ReturnType<typeof userEvent.setup>,
  panel: HTMLElement
): Promise<{ tarjeta: HTMLElement; formulario: HTMLElement }> {
  const tarjeta = await within(panel).findByRole('article', { name: 'Orden #aaaaaaaa' });
  await usuario.click(
    within(tarjeta).getByRole('button', { name: 'Reintegrar la orden #aaaaaaaa' })
  );
  const formulario = await within(tarjeta).findByRole('form', { name: 'Registrar reintegro' });
  return { tarjeta, formulario };
}

async function completarReintegro(
  usuario: ReturnType<typeof userEvent.setup>,
  formulario: HTMLElement,
  importe: string,
  motivo: string
): Promise<void> {
  await usuario.type(within(formulario).getByLabelText('Importe a reintegrar'), importe);
  await usuario.type(within(formulario).getByLabelText('Motivo del reintegro'), motivo);
}

describe('administración de tarifas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra la versión vigente con moneda, comisión y valores', async () => {
    instalarParametros(crearParametros());
    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Versión 1' })).toBeInTheDocument();
    expect(screen.getByText('ARS')).toBeInTheDocument();
    expect(screen.getByText('Comisión 20 %')).toBeInTheDocument();

    const viaje = screen.getByRole('region', { name: 'Valores de la tarifa del viaje' });
    expect(within(viaje).getAllByText(/\$\s*800,00/)).toHaveLength(2);
    expect(within(viaje).getByText(/\$\s*300,00/)).toBeInTheDocument();
    expect(within(viaje).getByText(/\$\s*50,00/)).toBeInTheDocument();

    const cancelacion = screen.getByRole('region', { name: 'Valores del cargo por cancelación' });
    expect(within(cancelacion).getByText(/\$\s*500,00/)).toBeInTheDocument();
    expect(within(cancelacion).getByText(/\$\s*50,00/)).toBeInTheDocument();
    expect(within(cancelacion).getByText(/\$\s*3\.000,00/)).toBeInTheDocument();

    expect(screen.getByLabelText('Moneda (ISO)')).toHaveValue('ARS');
    expect(screen.getByLabelText('Comisión (%)')).toHaveValue('20');
    expect(screen.getByLabelText('Base del viaje')).toHaveValue('800');
    expect(screen.getByLabelText('Valor por kilómetro del viaje')).toHaveValue('300');
    expect(screen.getByLabelText('Valor por minuto del viaje')).toHaveValue('50');
    expect(screen.getByLabelText('Base del cargo por cancelación')).toHaveValue('500');
    expect(screen.getByLabelText('Valor por kilómetro del cargo por cancelación')).toHaveValue(
      '50'
    );
    expect(screen.getByLabelText('Tope del cargo por cancelación')).toHaveValue('3000');
  });

  it('bloquea el envío de parámetros inválidos y no llama al PUT', async () => {
    let peticiones = 0;
    servidor.use(
      http.put('*/api/admin/tarifas/parametros', () => {
        peticiones += 1;
        return HttpResponse.json({ parametros: crearParametros() });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const formulario = await abrirFormularioParametros();
    const guardar = within(formulario).getByRole('button', { name: 'Guardar cambios' });

    const moneda = within(formulario).getByLabelText('Moneda (ISO)');
    await usuario.clear(moneda);
    await usuario.type(moneda, 'usd');
    await usuario.click(guardar);
    expect(
      within(formulario).getByText('Usá un código ISO de tres letras mayúsculas, por ejemplo ARS.')
    ).toBeInTheDocument();
    await usuario.clear(moneda);
    await usuario.type(moneda, 'ARS');

    const base = within(formulario).getByLabelText('Base del viaje');
    await usuario.clear(base);
    await usuario.type(base, '-5');
    await usuario.click(guardar);
    expect(
      within(formulario).getByText('Usá un número no negativo con hasta dos decimales.')
    ).toBeInTheDocument();
    await usuario.clear(base);
    await usuario.type(base, '800');

    const tope = within(formulario).getByLabelText('Tope del cargo por cancelación');
    await usuario.clear(tope);
    await usuario.type(tope, '0');
    await usuario.click(guardar);
    expect(within(formulario).getByText('Debe ser mayor que cero.')).toBeInTheDocument();
    await usuario.clear(tope);
    await usuario.type(tope, '3000');

    const comision = within(formulario).getByLabelText('Comisión (%)');
    await usuario.clear(comision);
    await usuario.type(comision, '101');
    await usuario.click(guardar);
    expect(
      within(formulario).getByText('La comisión debe estar entre 0 y 100.')
    ).toBeInTheDocument();

    expect(peticiones).toBe(0);
    expect(
      screen.queryByRole('group', { name: 'Confirmar nueva versión' })
    ).not.toBeInTheDocument();
  });

  it('envía el cuerpo exacto con la Idempotency-Key y muestra la versión nueva', async () => {
    const inicial = crearParametros();
    const cuerpos: ParametrosTarifariosEntrada[] = [];
    const claves: (string | null)[] = [];
    let parametros = inicial;

    servidor.use(
      http.get('*/api/admin/tarifas/parametros', () => HttpResponse.json({ parametros })),
      http.put('*/api/admin/tarifas/parametros', async ({ request }) => {
        const cuerpo = (await request.json()) as ParametrosTarifariosEntrada;
        cuerpos.push(cuerpo);
        claves.push(request.headers.get('Idempotency-Key'));
        parametros = {
          ...inicial,
          id: '00000000-0000-4000-8000-000000000702',
          version: 2,
          moneda: cuerpo.moneda,
          comisionPct: cuerpo.comisionPct ?? 20,
          viaje: {
            base: cuerpo.viaje.base,
            minimo: cuerpo.viaje.base,
            porKm: cuerpo.viaje.porKm,
            porMinuto: cuerpo.viaje.porMinuto
          },
          cargoCancelacion: cuerpo.cargoCancelacion,
          creadoEn: '2026-11-22T12:00:00.000Z'
        };
        return HttpResponse.json({ parametros });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const formulario = await abrirFormularioParametros();

    const base = within(formulario).getByLabelText('Base del viaje');
    await usuario.clear(base);
    await usuario.type(base, '850,5');
    const comision = within(formulario).getByLabelText('Comisión (%)');
    await usuario.clear(comision);
    await usuario.type(comision, '21,5');

    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('¿Crear la versión 2?')).toBeInTheDocument();
    await confirmarNuevaVersion(usuario);

    expect(await screen.findByText('Versión 2 creada.')).toBeInTheDocument();
    expect(cuerpos).toEqual([
      {
        moneda: 'ARS',
        viaje: { base: 850.5, porKm: 300, porMinuto: 50 },
        cargoCancelacion: { base: 500, porKm: 50, maximo: 3000 },
        comisionPct: 21.5
      }
    ]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(await screen.findByRole('heading', { name: 'Versión 2' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Versión 1' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Base del viaje')).toHaveValue('850.5');
    expect(screen.getByLabelText('Comisión (%)')).toHaveValue('21.5');
    expect(screen.getByText('Comisión 21,5 %')).toBeInTheDocument();
  });

  it('muestra el 409 de conflicto de parámetros', async () => {
    servidor.use(
      http.put('*/api/admin/tarifas/parametros', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'PARAMETROS_TARIFA_EN_CONFLICTO',
              mensaje: 'Otro administrador cambió los parámetros al mismo tiempo.',
              requestId: 'req-conflicto'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderPagina();
    const formulario = await abrirFormularioParametros();
    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar cambios' }));
    await confirmarNuevaVersion(usuario);

    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('No se pudo crear la versión');
    expect(alerta).toHaveTextContent('Otro administrador cambió los parámetros al mismo tiempo.');
    expect(alerta).toHaveTextContent('PARAMETROS_TARIFA_EN_CONFLICTO');
    expect(screen.getByRole('heading', { name: 'Versión 1' })).toBeInTheDocument();
  });

  it('conserva la clave tras un fallo y la renueva después del éxito', async () => {
    let parametros = crearParametros();
    const claves: (string | null)[] = [];
    let intentos = 0;

    servidor.use(
      http.get('*/api/admin/tarifas/parametros', () => HttpResponse.json({ parametros })),
      http.put('*/api/admin/tarifas/parametros', async ({ request }) => {
        intentos += 1;
        claves.push(request.headers.get('Idempotency-Key'));
        if (intentos === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No se pudo guardar la versión.',
                requestId: 'req-500'
              }
            },
            { status: 500 }
          );
        }
        parametros = { ...parametros, version: parametros.version + 1 };
        return HttpResponse.json({ parametros });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const formulario = await abrirFormularioParametros();
    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar cambios' }));
    await confirmarNuevaVersion(usuario);

    expect(await screen.findByText('No se pudo guardar la versión.')).toBeInTheDocument();
    await confirmarNuevaVersion(usuario);

    expect(await screen.findByText('Versión 2 creada.')).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);

    const formularioNuevo = await screen.findByRole('form', {
      name: 'Nueva versión de los parámetros'
    });
    await usuario.click(within(formularioNuevo).getByRole('button', { name: 'Guardar cambios' }));
    await confirmarNuevaVersion(usuario);

    expect(await screen.findByText('Versión 3 creada.')).toBeInTheDocument();
    expect(claves).toHaveLength(3);
    expect(claves[2]).not.toBe(claves[1]);
  });

  it('consulta el historial sólo al abrir la pestaña y sin filtros por omisión', async () => {
    const pedidos = instalarOrdenes(() => ({
      ordenes: [crearOrden()],
      siguienteCursor: null,
      total: 1
    }));

    const usuario = userEvent.setup();
    renderPagina();
    await screen.findByRole('heading', { name: 'Versión 1' });
    expect(pedidos).toHaveLength(0);

    const panel = await abrirOrdenes(usuario);
    expect(await within(panel).findByText('Mostrando 1 de 1 órdenes')).toBeInTheDocument();
    expect(pedidos).toHaveLength(1);

    const url = pedidos[0];
    expect(url?.searchParams.get('limite')).toBe('20');
    for (const clave of ['estado', 'tipo', 'usuarioId', 'viajeId', 'desde', 'hasta', 'cursor']) {
      expect(url?.searchParams.has(clave)).toBe(false);
    }

    const tarjeta = within(panel).getByRole('article', { name: 'Orden #aaaaaaaa' });
    expect(within(tarjeta).getByText('Pagada')).toBeInTheDocument();
    expect(
      within(tarjeta).getByText(/\$\s*2\.035,00/, { selector: 'p.text-xl' })
    ).toBeInTheDocument();
  });

  it('envía los filtros como parámetros y los limpia', async () => {
    const pedidos = instalarOrdenes(() => ({
      ordenes: [],
      siguienteCursor: null,
      total: 0
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    await within(panel).findByText('Todavía no hay órdenes registradas');

    await usuario.selectOptions(screen.getByLabelText('Estado de la orden'), 'capturada');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('capturada'));

    await usuario.selectOptions(screen.getByLabelText('Tipo de orden'), 'cancelacion');
    await waitFor(() => {
      expect(pedidos.at(-1)?.searchParams.get('tipo')).toBe('cancelacion');
      expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('capturada');
    });

    await usuario.type(
      screen.getByLabelText('Pagador (UUID, opcional)'),
      '11111111-1111-4111-8111-111111111111'
    );
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('usuarioId')).toBe(USUARIO_ID));

    await usuario.type(
      screen.getByLabelText('Viaje (UUID, opcional)'),
      '33333333-3333-4333-8333-333333333333'
    );
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('viajeId')).toBe(VIAJE_ID));

    await usuario.type(screen.getByLabelText('Desde (AAAA-MM-DD)'), '2026-11-01');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('desde')).toBe('2026-11-01'));

    await usuario.type(screen.getByLabelText('Hasta (AAAA-MM-DD)'), '2026-11-30');
    await waitFor(() => {
      expect(pedidos.at(-1)?.searchParams.get('hasta')).toBe('2026-11-30');
      expect(pedidos.at(-1)?.searchParams.get('desde')).toBe('2026-11-01');
    });

    const antesDeLimpiar = pedidos.length;
    await usuario.click(screen.getByRole('button', { name: 'Limpiar filtros' }));

    expect(screen.getByLabelText('Estado de la orden')).toHaveValue('todos');
    expect(screen.getByLabelText('Tipo de orden')).toHaveValue('todos');
    expect(screen.getByLabelText('Pagador (UUID, opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Viaje (UUID, opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Desde (AAAA-MM-DD)')).toHaveValue('');
    expect(screen.getByLabelText('Hasta (AAAA-MM-DD)')).toHaveValue('');

    await waitFor(() => {
      const nuevos = pedidos.slice(antesDeLimpiar);
      expect(
        nuevos.some(
          (url) =>
            !url.searchParams.has('estado') &&
            !url.searchParams.has('tipo') &&
            !url.searchParams.has('usuarioId') &&
            !url.searchParams.has('viajeId') &&
            !url.searchParams.has('desde') &&
            !url.searchParams.has('hasta')
        )
      ).toBe(true);
    });
  });

  it('no consulta con UUID, día o rango inválidos', async () => {
    const pedidos = instalarOrdenes(() => ({
      ordenes: [],
      siguienteCursor: null,
      total: 0
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    await within(panel).findByText('Todavía no hay órdenes registradas');

    const pagador = screen.getByLabelText('Pagador (UUID, opcional)');
    await usuario.type(pagador, 'no-es-uuid');
    expect(
      await screen.findByText(
        'Ingresá un UUID válido, por ejemplo 00000000-0000-4000-8000-000000000000.'
      )
    ).toBeInTheDocument();
    expect(pedidos.every((url) => url.searchParams.get('usuarioId') !== 'no-es-uuid')).toBe(true);

    await usuario.clear(pagador);
    await waitFor(() =>
      expect(screen.queryByText(/Ingresá un UUID válido/)).not.toBeInTheDocument()
    );

    const desde = screen.getByLabelText('Desde (AAAA-MM-DD)');
    await usuario.type(desde, '2026-02-30');
    expect(
      await screen.findByText('Ingresá una fecha real con formato AAAA-MM-DD.')
    ).toBeInTheDocument();
    expect(pedidos.every((url) => url.searchParams.get('desde') !== '2026-02-30')).toBe(true);

    await usuario.clear(desde);
    await usuario.type(desde, '2026-11-30');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('desde')).toBe('2026-11-30'));

    const hasta = screen.getByLabelText('Hasta (AAAA-MM-DD)');
    await usuario.type(hasta, '2026-11-01');
    expect(
      await screen.findByText('La fecha inicial no puede ser posterior a la final.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('La fecha final no puede ser anterior a la inicial.')
    ).toBeInTheDocument();
    expect(
      pedidos.every((url) => {
        const inicio = url.searchParams.get('desde');
        const fin = url.searchParams.get('hasta');
        return inicio === null || fin === null || inicio <= fin;
      })
    ).toBe(true);
  });

  it('pagina y agrega órdenes sin duplicarlas', async () => {
    const ordenA = crearOrden();
    const ordenB = crearOrden({
      id: ORDEN_B,
      creadoEn: '2026-11-21T12:04:00.000Z',
      actualizadoEn: '2026-11-21T12:04:00.000Z'
    });

    const pedidos = instalarOrdenes((url) => {
      if (url.searchParams.get('cursor') === '20') {
        return { ordenes: [ordenA, ordenB], siguienteCursor: null, total: 2 };
      }
      return { ordenes: [ordenA], siguienteCursor: '20', total: 2 };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);

    expect(await within(panel).findByText('Mostrando 1 de 2 órdenes')).toBeInTheDocument();
    await usuario.click(within(panel).getByRole('button', { name: 'Cargar más' }));

    expect(await within(panel).findByText('Mostrando 2 de 2 órdenes')).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '20')).toBe(true);

    const lista = within(panel).getByRole('list', { name: 'Órdenes de cobro' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
    expect(within(lista).getAllByRole('heading', { name: 'Orden #aaaaaaaa' })).toHaveLength(1);
    expect(within(lista).getByRole('heading', { name: 'Orden #bbbbbbbb' })).toBeInTheDocument();
  });

  it('muestra los estados vacíos general y filtrado', async () => {
    instalarOrdenes(() => ({ ordenes: [], siguienteCursor: null, total: 0 }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);

    expect(
      await within(panel).findByText('Todavía no hay órdenes registradas')
    ).toBeInTheDocument();

    await usuario.selectOptions(screen.getByLabelText('Estado de la orden'), 'capturada');

    expect(
      await within(panel).findByText('No hay órdenes que coincidan con los filtros')
    ).toBeInTheDocument();
  });

  it('muestra el error del historial y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/admin/tarifas/ordenes', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer el historial.',
                requestId: 'req-ordenes'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({
          ordenes: [crearOrden()],
          siguienteCursor: null,
          total: 1
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);

    expect(await within(panel).findByText('No pudimos cargar las órdenes')).toBeInTheDocument();
    expect(within(panel).getByText('No pudimos leer el historial.')).toBeInTheDocument();
    expect(within(panel).getByText('Referencia: req-ordenes')).toBeInTheDocument();

    await usuario.click(within(panel).getByRole('button', { name: 'Reintentar' }));

    expect(await within(panel).findByText('Mostrando 1 de 1 órdenes')).toBeInTheDocument();
    expect(within(panel).getByRole('heading', { name: 'Orden #aaaaaaaa' })).toBeInTheDocument();
  });

  it('sólo ofrece reintegro para órdenes capturadas o con reintegro parcial', async () => {
    instalarOrdenes(() => ({
      ordenes: [
        crearOrden(),
        crearOrden({ id: ORDEN_B, estado: 'reintegrada_parcial', reintegrado: 10 }),
        crearOrden({
          id: ORDEN_C,
          estado: 'pendiente',
          capturadoEn: null,
          comision: null,
          neto: null
        }),
        crearOrden({ id: ORDEN_D, estado: 'reintegrada_total', reintegrado: 2035 })
      ],
      siguienteCursor: null,
      total: 4
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    await within(panel).findByRole('heading', { name: 'Orden #aaaaaaaa' });

    expect(
      within(panel).getByRole('button', { name: 'Reintegrar la orden #aaaaaaaa' })
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: 'Reintegrar la orden #bbbbbbbb' })
    ).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Reintegrar la orden #cccccccc' })
    ).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Reintegrar la orden #dddddddd' })
    ).not.toBeInTheDocument();
    expect(
      within(panel).getAllByText('Esta orden no admite reintegros en su estado actual.')
    ).toHaveLength(2);
  });

  it('registra el reintegro con importe, motivo y clave, y actualiza la orden', async () => {
    let ordenActual = crearOrden();
    instalarOrdenes(() => ({ ordenes: [ordenActual], siguienteCursor: null, total: 1 }));
    const { cuerpos, claves } = instalarReintegros(({ ordenId, cuerpo }) => {
      expect(ordenId).toBe(ORDEN_A);
      ordenActual = {
        ...ordenActual,
        estado: 'reintegrada_parcial',
        reintegrado: cuerpo.importe,
        actualizadoEn: '2026-11-21T12:30:00.000Z'
      };
      return {
        exito: true,
        orden: ordenActual,
        operacion: crearOperacion({ importe: cuerpo.importe })
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    const { tarjeta, formulario } = await abrirReintegro(usuario, panel);

    await completarReintegro(usuario, formulario, '10', 'Devolución parcial por demora.');
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));

    expect(await within(panel).findByText(/Reintegro registrado\./)).toBeInTheDocument();
    expect(cuerpos).toEqual([{ importe: 10, motivo: 'Devolución parcial por demora.' }]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);

    await waitFor(() => expect(within(tarjeta).getByText('Reintegro parcial')).toBeInTheDocument());
    expect(within(tarjeta).getByText(/\$\s*10,00/)).toBeInTheDocument();
  });

  it('muestra REINTEGRO_INVALIDO al superar el saldo', async () => {
    instalarOrdenes(() => ({ ordenes: [crearOrden()], siguienteCursor: null, total: 1 }));
    instalarReintegros(() => ({
      exito: false,
      estado: 409,
      codigo: 'REINTEGRO_INVALIDO',
      mensaje: 'El importe supera el saldo reintegrable.'
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    const { formulario } = await abrirReintegro(usuario, panel);

    await completarReintegro(usuario, formulario, '5000', 'Intento por encima del saldo.');
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));

    const alerta = await within(formulario).findByRole('alert');
    expect(alerta).toHaveTextContent('No se pudo registrar el reintegro');
    expect(alerta).toHaveTextContent('El importe supera el saldo reintegrable.');
    expect(alerta).toHaveTextContent('REINTEGRO_INVALIDO');
    expect(within(formulario).getByRole('button', { name: 'Registrar reintegro' })).toBeEnabled();
  });

  it('muestra ORDEN_NO_REINTEGRABLE cuando la orden cambió de estado', async () => {
    instalarOrdenes(() => ({ ordenes: [crearOrden()], siguienteCursor: null, total: 1 }));
    instalarReintegros(() => ({
      exito: false,
      estado: 409,
      codigo: 'ORDEN_NO_REINTEGRABLE',
      mensaje: 'La orden ya no admite reintegros.'
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    const { formulario } = await abrirReintegro(usuario, panel);

    await completarReintegro(usuario, formulario, '10', 'La orden cambió de estado.');
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));

    const alerta = await within(formulario).findByRole('alert');
    expect(alerta).toHaveTextContent('La orden ya no admite reintegros.');
    expect(alerta).toHaveTextContent('ORDEN_NO_REINTEGRABLE');
  });

  it('conserva la clave del reintegro tras un fallo y la renueva después del éxito', async () => {
    let ordenActual = crearOrden();
    instalarOrdenes(() => ({ ordenes: [ordenActual], siguienteCursor: null, total: 1 }));
    let intentos = 0;
    const { claves } = instalarReintegros(({ cuerpo }) => {
      intentos += 1;
      if (intentos === 1) {
        return {
          exito: false,
          estado: 409,
          codigo: 'REINTEGRO_INVALIDO',
          mensaje: 'El importe supera el saldo reintegrable.'
        };
      }
      ordenActual = {
        ...ordenActual,
        estado: 'reintegrada_parcial',
        reintegrado: ordenActual.reintegrado + cuerpo.importe,
        actualizadoEn: '2026-11-21T12:30:00.000Z'
      };
      return {
        exito: true,
        orden: ordenActual,
        operacion: crearOperacion({ importe: cuerpo.importe })
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    const { tarjeta, formulario } = await abrirReintegro(usuario, panel);

    await completarReintegro(usuario, formulario, '10', 'Primer intento con saldo amplio.');
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));
    expect(
      await within(formulario).findByText('El importe supera el saldo reintegrable.')
    ).toBeInTheDocument();

    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar reintegro' }));
    expect(await within(panel).findByText(/Reintegro registrado\./)).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);

    await usuario.click(
      within(tarjeta).getByRole('button', { name: 'Reintegrar la orden #aaaaaaaa' })
    );
    const segundoFormulario = await within(tarjeta).findByRole('form', {
      name: 'Registrar reintegro'
    });
    await completarReintegro(usuario, segundoFormulario, '5', 'Segunda devolución parcial.');
    await usuario.click(
      within(segundoFormulario).getByRole('button', { name: 'Registrar reintegro' })
    );

    await waitFor(() => expect(claves).toHaveLength(3));
    expect(claves[2]).not.toBe(claves[1]);
  });

  it('no muestra detalle, token, PAN ni CVV en el historial', async () => {
    const ordenConSecretos = {
      ...crearOrden(),
      detalle: 'auditoria-interna-de-la-orden',
      token: 'tok_visa_4242',
      pan: '4242424242424242',
      cvv: '123'
    };

    instalarOrdenes(() => ({
      ordenes: [ordenConSecretos],
      siguienteCursor: null,
      total: 1
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirOrdenes(usuario);
    await within(panel).findByRole('heading', { name: 'Orden #aaaaaaaa' });

    const texto = document.body.textContent ?? '';
    expect(texto).not.toContain('auditoria-interna-de-la-orden');
    expect(texto).not.toContain('tok_visa_4242');
    expect(texto).not.toContain('4242424242424242');
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);
  });
});
