import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetodoPago, OrdenCobro } from '$lib/features/tarifas/tipos.js';
import PagosPageHarness from './PagosPageHarness.svelte';
import { servidor } from './servidor.js';

const USUARIO_ID = '00000000-0000-4000-8000-000000000001';
const CONDUCTOR_ID = '00000000-0000-4000-8000-000000000002';
const VIAJE_ID = '00000000-0000-4000-8000-000000000301';
const VIAJE_ID_2 = '00000000-0000-4000-8000-000000000302';

function crearMetodo(overrides: Partial<MetodoPago> = {}): MetodoPago {
  return {
    id: '00000000-0000-4000-8000-000000000101',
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

function crearOrden(overrides: Partial<OrdenCobro> = {}): OrdenCobro {
  return {
    id: '00000000-0000-4000-8000-000000000201',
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

const VISA_PREDETERMINADA = crearMetodo({ alias: 'Personal', predeterminado: true });
const MASTERCARD = crearMetodo({
  id: '00000000-0000-4000-8000-000000000102',
  marca: 'mastercard',
  ultimos4: '5555'
});

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina(cliente: QueryClient = crearCliente()): void {
  render(PagosPageHarness, { props: { cliente } });
}

function tarjetaDe(titulo: string): HTMLElement {
  const encabezado = screen.getByRole('heading', { name: titulo });
  const articulo = encabezado.closest('article');
  if (!(articulo instanceof HTMLElement)) {
    throw new Error(`No se encontró la tarjeta de ${titulo}`);
  }
  return articulo;
}

async function abrirFormularioAlta(): Promise<HTMLElement> {
  await screen.findByText('Todavía no tenés métodos de pago');
  const usuario = userEvent.setup();
  await usuario.click(screen.getByRole('button', { name: 'Agregar método de pago' }));
  return screen.getByRole('form', { name: 'Agregar método de pago' });
}

function instalarMetodos(responder: () => MetodoPago[]): void {
  servidor.use(
    http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos: responder() }))
  );
}

describe('pagos del pasajero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('carga los métodos activos y marca el predeterminado', async () => {
    instalarMetodos(() => [VISA_PREDETERMINADA, MASTERCARD]);

    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Mastercard ···· 5555' })).toBeInTheDocument();
    expect(screen.getByText('Alias: Personal')).toBeInTheDocument();
    expect(within(tarjetaDe('Visa ···· 4242')).getByText('Predeterminado')).toBeInTheDocument();
    expect(
      within(tarjetaDe('Visa ···· 4242')).queryByRole('button', {
        name: 'Marcar Visa ···· 4242 como predeterminado'
      })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Marcar Mastercard ···· 5555 como predeterminado' })
    ).toBeInTheDocument();
  });

  it('muestra el estado vacío y permite abrir el alta', async () => {
    instalarMetodos(() => []);

    renderPagina();

    expect(await screen.findByText('Todavía no tenés métodos de pago')).toBeInTheDocument();

    const formulario = await abrirFormularioAlta();
    expect(within(formulario).getByText(/Simulación: no se guardan datos reales/)).toBeVisible();
  });

  it('registra una Visa simulada con alias e Idempotency-Key', async () => {
    let metodos: MetodoPago[] = [];
    let cuerpo: unknown = null;
    let clave: string | null = null;

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos })),
      http.post('*/api/tarifas/me/metodos-pago', async ({ request }) => {
        cuerpo = await request.json();
        clave = request.headers.get('Idempotency-Key');
        const nuevo = crearMetodo({
          id: '00000000-0000-4000-8000-000000000103',
          alias: 'Personal',
          predeterminado: true
        });
        metodos = [nuevo];
        return HttpResponse.json({ metodo: nuevo }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByText('Todavía no tenés métodos de pago');
    await usuario.click(screen.getByRole('button', { name: 'Agregar método de pago' }));

    const formulario = screen.getByRole('form', { name: 'Agregar método de pago' });
    await usuario.selectOptions(
      within(formulario).getByLabelText('Tarjeta simulada'),
      'tok_visa_4242'
    );
    await usuario.type(within(formulario).getByLabelText('Alias (opcional)'), 'Personal');
    await usuario.click(within(formulario).getByRole('button', { name: 'Agregar método' }));

    expect(await screen.findByText('Método de pago agregado.')).toBeInTheDocument();
    expect(cuerpo).toEqual({ token: 'tok_visa_4242', alias: 'Personal' });
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(await screen.findByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
  });

  it('exige elegir una tarjeta antes de enviar el alta', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos: [] })),
      http.post('*/api/tarifas/me/metodos-pago', () => {
        peticiones += 1;
        return new HttpResponse(null, { status: 201 });
      })
    );

    renderPagina();
    const formulario = await abrirFormularioAlta();

    const usuario = userEvent.setup();
    await usuario.click(within(formulario).getByRole('button', { name: 'Agregar método' }));

    expect(screen.getByText('Elegí una tarjeta simulada.')).toBeInTheDocument();
    expect(peticiones).toBe(0);
  });

  it('valida que el alias editado no quede vacío', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json({ metodos: [VISA_PREDETERMINADA] })
      ),
      http.patch('*/api/tarifas/me/metodos-pago/:metodoId', () => {
        peticiones += 1;
        return HttpResponse.json({ metodo: VISA_PREDETERMINADA });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(
      await screen.findByRole('button', { name: 'Editar alias de Visa ···· 4242' })
    );
    const formulario = screen.getByRole('form', { name: 'Editar alias de Visa ···· 4242' });
    const campo = within(formulario).getByLabelText('Alias');
    await usuario.clear(campo);
    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar alias' }));

    expect(screen.getByText('Ingresá un alias de entre 1 y 50 caracteres.')).toBeInTheDocument();
    expect(peticiones).toBe(0);
  });

  it('muestra el tope de métodos activos y deshabilita el alta', async () => {
    const llenos = Array.from({ length: 10 }, (_, indice) =>
      crearMetodo({
        id: `00000000-0000-4000-8000-00000000${String(indice).padStart(4, '0')}`,
        ultimos4: String(4000 + indice),
        alias: `Método ${indice + 1}`
      })
    );
    instalarMetodos(() => llenos);

    renderPagina();

    expect(
      await screen.findByText(
        'Alcanzaste el máximo de 10 métodos de pago activos. Eliminá uno para agregar otro.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar método de pago' })).toBeDisabled();
  });

  it('muestra el 409 LIMITE_METODOS_ALCANZADO del backend', async () => {
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json({ metodos: [VISA_PREDETERMINADA] })
      ),
      http.post('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'LIMITE_METODOS_ALCANZADO',
              mensaje: 'Un pasajero no puede tener más de 10 métodos de pago activos.',
              requestId: 'req-limite'
            }
          },
          { status: 409 }
        )
      )
    );

    renderPagina();
    await screen.findByRole('heading', { name: 'Visa ···· 4242' });

    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Agregar método de pago' }));
    const formulario = screen.getByRole('form', { name: 'Agregar método de pago' });
    await usuario.selectOptions(
      within(formulario).getByLabelText('Tarjeta simulada'),
      'tok_visa_4242'
    );
    await usuario.click(within(formulario).getByRole('button', { name: 'Agregar método' }));

    expect(
      await screen.findByText('Un pasajero no puede tener más de 10 métodos de pago activos.')
    ).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Agregar método de pago' })).toBeInTheDocument();
  });

  it('muestra el 400 METODO_PAGO_INVALIDO del backend', async () => {
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos: [] })),
      http.post('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'METODO_PAGO_INVALIDO',
              mensaje: 'El token de pago no es válido.',
              requestId: 'req-token'
            }
          },
          { status: 400 }
        )
      )
    );

    renderPagina();
    const formulario = await abrirFormularioAlta();

    const usuario = userEvent.setup();
    await usuario.selectOptions(
      within(formulario).getByLabelText('Tarjeta simulada'),
      'tok_mastercard_5555'
    );
    await usuario.click(within(formulario).getByRole('button', { name: 'Agregar método' }));

    expect(await screen.findByText('El token de pago no es válido.')).toBeInTheDocument();
  });

  it('marca otro método como predeterminado y desmarca el anterior', async () => {
    let metodos: MetodoPago[] = [VISA_PREDETERMINADA, MASTERCARD];
    let cuerpo: unknown = null;
    let metodoId: string | null = null;

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos })),
      http.patch('*/api/tarifas/me/metodos-pago/:metodoId', async ({ request, params }) => {
        cuerpo = await request.json();
        metodoId = String(params.metodoId);
        metodos = metodos.map((metodo) => ({
          ...metodo,
          predeterminado: metodo.id === MASTERCARD.id
        }));
        return HttpResponse.json({ metodo: metodos.find((metodo) => metodo.id === metodoId) });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(
      await screen.findByRole('button', { name: 'Marcar Mastercard ···· 5555 como predeterminado' })
    );

    expect(await screen.findByText('Método predeterminado actualizado.')).toBeInTheDocument();
    expect(cuerpo).toEqual({ predeterminado: true });
    expect(metodoId).toBe(MASTERCARD.id);

    await waitFor(() => {
      expect(
        within(tarjetaDe('Mastercard ···· 5555')).getByText('Predeterminado')
      ).toBeInTheDocument();
      expect(
        within(tarjetaDe('Visa ···· 4242')).queryByText('Predeterminado')
      ).not.toBeInTheDocument();
    });
  });

  it('actualiza el alias con un PATCH', async () => {
    let metodos: MetodoPago[] = [VISA_PREDETERMINADA];
    let cuerpo: unknown = null;

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos })),
      http.patch('*/api/tarifas/me/metodos-pago/:metodoId', async ({ request, params }) => {
        cuerpo = await request.json();
        metodos = metodos.map((metodo) =>
          metodo.id === String(params.metodoId) ? { ...metodo, alias: 'Trabajo' } : metodo
        );
        return HttpResponse.json({
          metodo: metodos.find((metodo) => metodo.id === String(params.metodoId))
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(
      await screen.findByRole('button', { name: 'Editar alias de Visa ···· 4242' })
    );
    const formulario = screen.getByRole('form', { name: 'Editar alias de Visa ···· 4242' });
    const campo = within(formulario).getByLabelText('Alias');
    await usuario.clear(campo);
    await usuario.type(campo, 'Trabajo');
    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar alias' }));

    expect(await screen.findByText('Alias actualizado.')).toBeInTheDocument();
    expect(cuerpo).toEqual({ alias: 'Trabajo' });
    expect(await screen.findByText('Alias: Trabajo')).toBeInTheDocument();
  });

  it('elimina un método después de confirmar', async () => {
    let metodos: MetodoPago[] = [VISA_PREDETERMINADA];
    let borrado: string | null = null;

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos })),
      http.delete('*/api/tarifas/me/metodos-pago/:metodoId', ({ params }) => {
        borrado = String(params.metodoId);
        metodos = [];
        return new HttpResponse(null, { status: 204 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Eliminar Visa ···· 4242' }));
    expect(screen.getByText('¿Eliminar Visa ···· 4242?')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Método de pago eliminado.')).toBeInTheDocument();
    expect(borrado).toBe(VISA_PREDETERMINADA.id);
    expect(await screen.findByText('Todavía no tenés métodos de pago')).toBeInTheDocument();
  });

  it('no elimina nada si se cancela la confirmación', async () => {
    let peticiones = 0;

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json({ metodos: [VISA_PREDETERMINADA] })
      ),
      http.delete('*/api/tarifas/me/metodos-pago/:metodoId', () => {
        peticiones += 1;
        return new HttpResponse(null, { status: 204 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Eliminar Visa ···· 4242' }));
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(screen.queryByText('¿Eliminar Visa ···· 4242?')).not.toBeInTheDocument();
    });
    expect(peticiones).toBe(0);
    expect(screen.getByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
  });

  it('carga el historial propio, pagina y muestra estados e importes', async () => {
    const capturada = crearOrden();
    const reintegrada = crearOrden({
      id: '00000000-0000-4000-8000-000000000202',
      viajeId: VIAJE_ID_2,
      estado: 'reintegrada_parcial',
      importe: 5000,
      reintegrado: 1500
    });
    const pendiente = crearOrden({
      id: '00000000-0000-4000-8000-000000000203',
      tipo: 'cancelacion',
      estado: 'pendiente',
      importe: 800,
      comision: null,
      neto: null,
      motivoEstado: 'PAGO_RECHAZADO',
      capturadoEn: null,
      viajeId: null
    });

    const pedidos: URL[] = [];
    servidor.use(
      http.get('*/api/tarifas/me/pagos', ({ request }) => {
        const url = new URL(request.url);
        pedidos.push(url);
        if (url.searchParams.get('cursor') === '2') {
          return HttpResponse.json({ ordenes: [pendiente], siguienteCursor: null, total: 3 });
        }
        return HttpResponse.json({
          ordenes: [capturada, reintegrada],
          siguienteCursor: '2',
          total: 3
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    await usuario.click(screen.getByRole('tab', { name: 'Historial' }));

    expect(await screen.findByText('Mostrando 2 de 3 pagos')).toBeInTheDocument();
    expect(screen.getByText('Pagada')).toBeInTheDocument();
    expect(screen.getByText('Reintegro parcial')).toBeInTheDocument();
    expect(screen.getByText(/\$\s*2\.035,00/)).toBeInTheDocument();
    expect(screen.getByText(/\$\s*1\.500,00/)).toBeInTheDocument();
    expect(screen.getAllByText('Viaje')).toHaveLength(2);
    expect(pedidos[0]?.searchParams.get('limite')).toBe('20');
    expect(pedidos[0]?.searchParams.has('usuarioId')).toBe(false);

    const enlaces = screen.getAllByRole('link', { name: 'Ver viaje' });
    expect(enlaces).toHaveLength(2);
    expect(enlaces[0]).toHaveAttribute('href', `/pasajero/viaje/${capturada.viajeId}`);

    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText('Mostrando 3 de 3 pagos')).toBeInTheDocument();
    expect(screen.getByText('Pago rechazado')).toBeInTheDocument();
    expect(screen.getByText('Cargo por cancelación')).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '2')).toBe(true);
    expect(screen.getAllByRole('link', { name: 'Ver viaje' })).toHaveLength(2);
  });

  it('muestra el historial vacío', async () => {
    instalarMetodos(() => [VISA_PREDETERMINADA]);

    const usuario = userEvent.setup();
    renderPagina();
    await usuario.click(screen.getByRole('tab', { name: 'Historial' }));

    expect(await screen.findByText('Todavía no tenés pagos')).toBeInTheDocument();
  });

  it('muestra el error del historial y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json({ metodos: [VISA_PREDETERMINADA] })
      ),
      http.get('*/api/tarifas/me/pagos', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer tus pagos.',
                requestId: 'req-pagos'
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
    await usuario.click(screen.getByRole('tab', { name: 'Historial' }));

    expect(await screen.findByText('No pudimos cargar tus pagos')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer tus pagos.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-pagos')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Mostrando 1 de 1 pagos')).toBeInTheDocument();
    expect(screen.getByText('Pagada')).toBeInTheDocument();
  });

  it('muestra el error de los métodos y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer tus métodos.',
                requestId: 'req-metodos'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ metodos: [VISA_PREDETERMINADA] });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos cargar tus métodos de pago')).toBeInTheDocument();
    expect(screen.getByText('No pudimos leer tus métodos.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
  });

  it('sólo consulta la pestaña activa', async () => {
    const pedidosMetodos: URL[] = [];
    const pedidosPagos: URL[] = [];

    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', ({ request }) => {
        pedidosMetodos.push(new URL(request.url));
        return HttpResponse.json({ metodos: [VISA_PREDETERMINADA] });
      }),
      http.get('*/api/tarifas/me/pagos', ({ request }) => {
        pedidosPagos.push(new URL(request.url));
        return HttpResponse.json({ ordenes: [], siguienteCursor: null, total: 0 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
    expect(pedidosMetodos).toHaveLength(1);
    expect(pedidosPagos).toHaveLength(0);

    await usuario.click(screen.getByRole('tab', { name: 'Historial' }));
    expect(await screen.findByText('Todavía no tenés pagos')).toBeInTheDocument();
    expect(pedidosPagos).toHaveLength(1);
    expect(pedidosMetodos).toHaveLength(1);

    await usuario.click(screen.getByRole('tab', { name: 'Métodos' }));
    expect(await screen.findByRole('heading', { name: 'Visa ···· 4242' })).toBeInTheDocument();
    expect(pedidosMetodos).toHaveLength(1);
    expect(pedidosPagos).toHaveLength(1);
  });

  it('no expone tokens ni identificadores internos en el texto', async () => {
    servidor.use(
      http.get('*/api/tarifas/me/metodos-pago', () =>
        HttpResponse.json({ metodos: [VISA_PREDETERMINADA, MASTERCARD] })
      ),
      http.get('*/api/tarifas/me/pagos', () =>
        HttpResponse.json({
          ordenes: [crearOrden(), crearOrden({ id: '00000000-0000-4000-8000-000000000299' })],
          siguienteCursor: null,
          total: 2
        })
      )
    );

    const usuario = userEvent.setup();
    renderPagina();

    await screen.findByRole('heading', { name: 'Visa ···· 4242' });
    await usuario.click(screen.getByRole('tab', { name: 'Historial' }));
    await screen.findByText('Mostrando 2 de 2 pagos');

    const texto = document.body.textContent ?? '';
    expect(texto).not.toContain('tok_visa_4242');
    expect(texto).not.toContain('tok_mastercard_5555');
    expect(texto).not.toContain(USUARIO_ID);
    expect(texto).not.toContain(CONDUCTOR_ID);
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);
  });
});
