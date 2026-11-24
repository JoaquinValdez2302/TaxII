import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type {
  LineaLiquidacion,
  Liquidacion,
  LiquidacionEntrada
} from '$lib/features/tarifas/gestion/tipos.js';
import AdminTarifasHarness from './AdminTarifasHarness.svelte';
import {
  CONDUCTOR_LIQUIDACION_ID,
  LIQUIDACION_A,
  LIQUIDACION_B,
  OPERADOR_LIQUIDACION_ID,
  crearLineaLiquidacion,
  crearLiquidacion
} from './fixtures/liquidaciones.js';
import { servidor } from './servidor.js';

const DESDE = '2026-11-01';
const HASTA = '2026-11-21';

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
  render(AdminTarifasHarness, { props: { cliente: crearCliente() } });
}

async function abrirLiquidaciones(
  usuario: ReturnType<typeof userEvent.setup>
): Promise<HTMLElement> {
  await usuario.click(screen.getByRole('tab', { name: 'Liquidaciones' }));
  return screen.findByRole('tabpanel', { name: 'Liquidaciones' });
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

async function formularioLiquidacion(): Promise<HTMLElement> {
  return screen.findByRole('form', { name: 'Nueva liquidación' });
}

async function completarFormulario(
  usuario: ReturnType<typeof userEvent.setup>,
  datos: { conductor?: string; desde?: string; hasta?: string } = {}
): Promise<HTMLElement> {
  const formulario = await formularioLiquidacion();
  const conductor = within(formulario).getByLabelText('Conductor (UUID)');
  await usuario.clear(conductor);
  await usuario.type(conductor, datos.conductor ?? CONDUCTOR_LIQUIDACION_ID);
  const desde = within(formulario).getByLabelText('Desde del período a liquidar (AAAA-MM-DD)');
  await usuario.clear(desde);
  await usuario.type(desde, datos.desde ?? DESDE);
  const hasta = within(formulario).getByLabelText('Hasta del período a liquidar (AAAA-MM-DD)');
  await usuario.clear(hasta);
  await usuario.type(hasta, datos.hasta ?? HASTA);
  return formulario;
}

async function enviarFormulario(usuario: ReturnType<typeof userEvent.setup>): Promise<void> {
  const formulario = await formularioLiquidacion();
  // La mutación vuelve a `idle` en el siguiente tick de TanStack: esperamos al botón habilitado
  // para no hacer clic mientras todavía dice «Creando liquidación…».
  const boton = await within(formulario).findByRole('button', { name: 'Crear liquidación' });
  await usuario.click(boton);
}

function crearExito(
  datos: LiquidacionEntrada,
  estado: 'pendiente' | 'liquidada',
  creada: boolean
): { liquidacion: Liquidacion; ordenes: LineaLiquidacion[]; creada: boolean } {
  const liquidacion = crearLiquidacion({ ...datos, estado });
  return {
    liquidacion,
    ordenes: [crearLineaLiquidacion({ liquidacionId: liquidacion.id })],
    creada
  };
}

describe('liquidaciones de tarifas', () => {
  it('consulta las liquidaciones sólo al abrir la pestaña y sin filtros por omisión', async () => {
    const liquidacion = crearLiquidacion();
    const pedidos = instalarLiquidaciones(() => ({
      liquidaciones: [liquidacion],
      siguienteCursor: null,
      total: 1
    }));

    const usuario = userEvent.setup();
    renderPagina();
    await screen.findByRole('heading', { name: 'Versión 1' });
    expect(pedidos).toHaveLength(0);

    const panel = await abrirLiquidaciones(usuario);
    expect(await within(panel).findByText('Mostrando 1 de 1 liquidaciones')).toBeInTheDocument();
    expect(pedidos).toHaveLength(1);

    const url = pedidos[0];
    expect(url?.searchParams.get('limite')).toBe('20');
    for (const clave of ['conductorUsuarioId', 'estado', 'desde', 'hasta', 'cursor']) {
      expect(url?.searchParams.has(clave)).toBe(false);
    }

    const tarjeta = within(panel).getByRole('article', { name: 'Liquidación #aaaaaaaa' });
    expect(within(tarjeta).getByText('Pendiente')).toBeInTheDocument();
    expect(within(tarjeta).getByText(CONDUCTOR_LIQUIDACION_ID)).toBeInTheDocument();
    expect(within(tarjeta).getByText('01/11/2026 – 21/11/2026')).toBeInTheDocument();
    expect(
      within(tarjeta).getByText(/\$\s*1\.628,00/, { selector: 'p.text-xl' })
    ).toBeInTheDocument();
  });

  it('envía los filtros de conductor, estado y días, y los limpia', async () => {
    const pedidos = instalarLiquidaciones(() => ({
      liquidaciones: [],
      siguienteCursor: null,
      total: 0
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    await within(panel).findByText('Todavía no hay liquidaciones registradas');

    await usuario.selectOptions(screen.getByLabelText('Estado de la liquidación'), 'liquidada');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('liquidada'));

    await usuario.type(
      screen.getByLabelText('Conductor (UUID, opcional)'),
      CONDUCTOR_LIQUIDACION_ID
    );
    await waitFor(() =>
      expect(pedidos.at(-1)?.searchParams.get('conductorUsuarioId')).toBe(CONDUCTOR_LIQUIDACION_ID)
    );

    await usuario.type(screen.getByLabelText('Desde de la creación (AAAA-MM-DD)'), DESDE);
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('desde')).toBe(DESDE));

    await usuario.type(screen.getByLabelText('Hasta de la creación (AAAA-MM-DD)'), '2026-11-30');
    await waitFor(() => {
      expect(pedidos.at(-1)?.searchParams.get('hasta')).toBe('2026-11-30');
      expect(pedidos.at(-1)?.searchParams.get('desde')).toBe(DESDE);
    });

    const antesDeLimpiar = pedidos.length;
    await usuario.click(screen.getByRole('button', { name: 'Limpiar filtros' }));

    expect(screen.getByLabelText('Estado de la liquidación')).toHaveValue('todos');
    expect(screen.getByLabelText('Conductor (UUID, opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Desde de la creación (AAAA-MM-DD)')).toHaveValue('');
    expect(screen.getByLabelText('Hasta de la creación (AAAA-MM-DD)')).toHaveValue('');

    await waitFor(() => {
      const nuevos = pedidos.slice(antesDeLimpiar);
      expect(
        nuevos.some(
          (url) =>
            !url.searchParams.has('estado') &&
            !url.searchParams.has('conductorUsuarioId') &&
            !url.searchParams.has('desde') &&
            !url.searchParams.has('hasta')
        )
      ).toBe(true);
    });
  });

  it('no consulta con UUID, día o rango inválidos', async () => {
    const pedidos = instalarLiquidaciones(() => ({
      liquidaciones: [],
      siguienteCursor: null,
      total: 0
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    await within(panel).findByText('Todavía no hay liquidaciones registradas');

    const conductor = screen.getByLabelText('Conductor (UUID, opcional)');
    await usuario.type(conductor, 'no-es-uuid');
    expect(await screen.findByText(/Ingresá un UUID válido/)).toBeInTheDocument();
    expect(
      pedidos.every((url) => url.searchParams.get('conductorUsuarioId') !== 'no-es-uuid')
    ).toBe(true);

    await usuario.clear(conductor);
    await waitFor(() =>
      expect(screen.queryByText(/Ingresá un UUID válido/)).not.toBeInTheDocument()
    );

    const desde = screen.getByLabelText('Desde de la creación (AAAA-MM-DD)');
    await usuario.type(desde, '2026-02-30');
    expect(
      await screen.findByText('Ingresá una fecha real con formato AAAA-MM-DD.')
    ).toBeInTheDocument();
    expect(pedidos.every((url) => url.searchParams.get('desde') !== '2026-02-30')).toBe(true);

    await usuario.clear(desde);
    await usuario.type(desde, '2026-11-30');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('desde')).toBe('2026-11-30'));

    const hasta = screen.getByLabelText('Hasta de la creación (AAAA-MM-DD)');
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

    await usuario.clear(desde);
    await usuario.clear(hasta);
    await usuario.type(desde, '2026-01-01');
    await usuario.type(hasta, '2026-01-02');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('hasta')).toBe('2026-01-02'));
  });

  it('bloquea el alta con UUID, fechas o período inválidos y no llama al POST', async () => {
    instalarLiquidaciones(() => ({ liquidaciones: [], siguienteCursor: null, total: 0 }));
    const { cuerpos } = instalarCrear(() => ({
      estado: 201,
      cuerpo: {
        liquidacion: crearLiquidacion(),
        ordenes: [crearLineaLiquidacion()],
        creada: true
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    await abrirLiquidaciones(usuario);
    const formulario = await formularioLiquidacion();

    const conductor = within(formulario).getByLabelText('Conductor (UUID)');
    await usuario.type(conductor, 'no-es-uuid');
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear liquidación' }));
    expect(await within(formulario).findByText(/Ingresá un UUID válido/)).toBeInTheDocument();
    await usuario.clear(conductor);
    await usuario.type(conductor, CONDUCTOR_LIQUIDACION_ID);

    const desde = within(formulario).getByLabelText('Desde del período a liquidar (AAAA-MM-DD)');
    const hasta = within(formulario).getByLabelText('Hasta del período a liquidar (AAAA-MM-DD)');
    await usuario.type(desde, '2026-01-01');
    await usuario.type(hasta, '2027-01-02');
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear liquidación' }));
    expect(
      await within(formulario).findByText('El período no puede superar los 366 días.')
    ).toBeInTheDocument();

    await usuario.clear(hasta);
    await usuario.type(hasta, '2025-12-31');
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear liquidación' }));
    expect(
      await within(formulario).findByText('La fecha final no puede ser anterior a la inicial.')
    ).toBeInTheDocument();

    await usuario.clear(hasta);
    await usuario.type(hasta, '2026-02-30');
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear liquidación' }));
    expect(
      await within(formulario).findByText('Ingresá una fecha real con formato AAAA-MM-DD.')
    ).toBeInTheDocument();

    expect(cuerpos).toHaveLength(0);
  });

  it('muestra los estados vacíos general y filtrado', async () => {
    instalarLiquidaciones(() => ({ liquidaciones: [], siguienteCursor: null, total: 0 }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);

    expect(
      await within(panel).findByText('Todavía no hay liquidaciones registradas')
    ).toBeInTheDocument();

    await usuario.selectOptions(screen.getByLabelText('Estado de la liquidación'), 'pendiente');

    expect(
      await within(panel).findByText('No hay liquidaciones que coincidan con los filtros')
    ).toBeInTheDocument();
  });

  it('muestra el error del historial y permite reintentar', async () => {
    let peticiones = 0;
    servidor.use(
      http.get('*/api/admin/tarifas/liquidaciones', () => {
        peticiones += 1;
        if (peticiones === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos leer las liquidaciones.',
                requestId: 'req-liquidaciones'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({
          liquidaciones: [crearLiquidacion()],
          siguienteCursor: null,
          total: 1
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);

    expect(
      await within(panel).findByText('No pudimos cargar las liquidaciones')
    ).toBeInTheDocument();
    expect(within(panel).getByText('No pudimos leer las liquidaciones.')).toBeInTheDocument();
    expect(within(panel).getByText('Referencia: req-liquidaciones')).toBeInTheDocument();

    await usuario.click(within(panel).getByRole('button', { name: 'Reintentar' }));

    expect(await within(panel).findByText('Mostrando 1 de 1 liquidaciones')).toBeInTheDocument();
    expect(
      within(panel).getByRole('article', { name: 'Liquidación #aaaaaaaa' })
    ).toBeInTheDocument();
  });

  it('crea la liquidación con el cuerpo exacto y la clave, y distingue creada de existente', async () => {
    let creadas: Liquidacion[] = [];
    instalarLiquidaciones(() => ({
      liquidaciones: creadas,
      siguienteCursor: null,
      total: creadas.length
    }));

    let llamadas = 0;
    const { cuerpos, claves } = instalarCrear((datos) => {
      llamadas += 1;
      if (llamadas === 1) {
        const resultado = crearExito(datos, 'pendiente', true);
        creadas = [resultado.liquidacion];
        return { estado: 201, cuerpo: { ...resultado } };
      }
      return {
        estado: 200,
        cuerpo: {
          liquidacion: crearLiquidacion(),
          ordenes: [crearLineaLiquidacion()],
          creada: false
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    await within(panel).findByText('Todavía no hay liquidaciones registradas');

    await completarFormulario(usuario);
    await enviarFormulario(usuario);

    expect(await screen.findByText('Liquidación creada con 1 orden incluida.')).toBeInTheDocument();
    expect(cuerpos).toEqual([
      { conductorUsuarioId: CONDUCTOR_LIQUIDACION_ID, desde: DESDE, hasta: HASTA }
    ]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(claves).toHaveLength(1);

    expect(
      await within(panel).findByRole('article', { name: 'Liquidación #aaaaaaaa' })
    ).toBeInTheDocument();

    await enviarFormulario(usuario);
    expect(
      await screen.findByText(
        'Ya existía una liquidación para ese conductor y período; no se recalculó ni se incorporaron órdenes nuevas.'
      )
    ).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[1]).not.toBe(claves[0]);
  });

  it('expone los conflictos del alta con su código y una pista', async () => {
    const casos = [
      {
        desde: '2026-10-01',
        codigo: 'PERIODO_SOLAPADO',
        mensaje: 'El período se superpone con otra liquidación.',
        pista: 'Ya hay otra liquidación del mismo conductor que se superpone con ese período.'
      },
      {
        desde: '2026-10-02',
        codigo: 'SIN_ORDENES_LIQUIDABLES',
        mensaje: 'El período no tiene órdenes liquidables.',
        pista: 'El período no tiene órdenes de viaje capturadas y sin liquidar para ese conductor.'
      },
      {
        desde: '2026-10-03',
        codigo: 'LIQUIDACION_DESACTUALIZADA',
        mensaje: 'La liquidación quedó desactualizada.',
        pista: 'Una orden cambió mientras se calculaba la liquidación. Volvé a intentarlo.'
      }
    ];

    instalarLiquidaciones(() => ({ liquidaciones: [], siguienteCursor: null, total: 0 }));
    instalarCrear((datos) => {
      const caso = casos.find((candidato) => candidato.desde === datos.desde) ?? casos[0];
      return {
        estado: 409,
        cuerpo: {
          error: {
            codigo: caso.codigo,
            mensaje: caso.mensaje,
            requestId: 'req-conflicto-liquidacion'
          }
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    await abrirLiquidaciones(usuario);

    for (const caso of casos) {
      await completarFormulario(usuario, { desde: caso.desde });
      await enviarFormulario(usuario);

      const codigo = await screen.findByText(caso.codigo);
      const alerta = codigo.closest('[role="alert"]');
      expect(alerta).not.toBeNull();
      expect(alerta).toHaveTextContent('No se pudo crear la liquidación');
      expect(alerta).toHaveTextContent(caso.mensaje);
      expect(alerta).toHaveTextContent(caso.pista);
    }
  });

  it('conserva la clave del alta tras un fallo y la renueva después del éxito', async () => {
    instalarLiquidaciones(() => ({ liquidaciones: [], siguienteCursor: null, total: 0 }));
    let intentos = 0;
    const { claves } = instalarCrear((datos) => {
      intentos += 1;
      if (intentos === 1) {
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'No se pudo calcular la liquidación.',
              requestId: 'req-500'
            }
          }
        };
      }
      if (intentos === 2) {
        return { estado: 201, cuerpo: { ...crearExito(datos, 'pendiente', true) } };
      }
      return {
        estado: 200,
        cuerpo: {
          liquidacion: crearLiquidacion(),
          ordenes: [crearLineaLiquidacion()],
          creada: false
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    await abrirLiquidaciones(usuario);
    await completarFormulario(usuario);
    await enviarFormulario(usuario);

    expect(await screen.findByText('No se pudo calcular la liquidación.')).toBeInTheDocument();
    await enviarFormulario(usuario);
    expect(await screen.findByText('Liquidación creada con 1 orden incluida.')).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);

    await enviarFormulario(usuario);
    expect(
      await screen.findByText(
        'Ya existía una liquidación para ese conductor y período; no se recalculó ni se incorporaron órdenes nuevas.'
      )
    ).toBeInTheDocument();
    expect(claves).toHaveLength(3);
    expect(claves[2]).not.toBe(claves[1]);
  });

  it('paga una liquidación pendiente con la clave y muestra la referencia simulada', async () => {
    let liquidacion = crearLiquidacion();
    instalarLiquidaciones(() => ({
      liquidaciones: [liquidacion],
      siguienteCursor: null,
      total: 1
    }));
    const { ids, claves } = instalarPago((id) => {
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

    expect(
      await within(panel).findByText(
        'Liquidación #aaaaaaaa pagada. El pago quedó registrado con su referencia simulada.'
      )
    ).toBeInTheDocument();

    expect(ids).toEqual([LIQUIDACION_A]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);

    await waitFor(() =>
      expect(within(tarjeta).getByText('Liquidada', { selector: 'span' })).toBeInTheDocument()
    );
    expect(within(tarjeta).getByText(`sim-liq-${LIQUIDACION_A}`)).toBeInTheDocument();
    expect(
      within(tarjeta).queryByRole('button', { name: 'Pagar la liquidación #aaaaaaaa' })
    ).not.toBeInTheDocument();
    expect(
      within(tarjeta).queryByRole('group', { name: /Confirmar pago/ })
    ).not.toBeInTheDocument();

    expect(ids).toHaveLength(1);
  });

  it('muestra el error del pago, conserva la clave y la renueva para otra liquidación', async () => {
    let pendienteA = crearLiquidacion();
    let pendienteB = crearLiquidacion({
      id: LIQUIDACION_B,
      desde: '2026-10-01',
      hasta: '2026-10-31',
      creadoEn: '2026-11-20T12:20:00.000Z',
      actualizadoEn: '2026-11-20T12:20:00.000Z'
    });
    instalarLiquidaciones(() => ({
      liquidaciones: [pendienteA, pendienteB],
      siguienteCursor: null,
      total: 2
    }));

    let intentosA = 0;
    const { claves } = instalarPago((id) => {
      if (id === LIQUIDACION_A && intentosA === 0) {
        intentosA += 1;
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'No se pudo registrar el pago.',
              requestId: 'req-pago-500'
            }
          }
        };
      }

      const actual =
        id === LIQUIDACION_A
          ? (pendienteA = {
              ...pendienteA,
              estado: 'liquidada',
              referencia: `sim-liq-${id}`,
              liquidadaEn: '2026-11-22T10:00:00.000Z',
              liquidadaPor: OPERADOR_LIQUIDACION_ID,
              actualizadoEn: '2026-11-22T10:00:00.000Z'
            })
          : (pendienteB = {
              ...pendienteB,
              estado: 'liquidada',
              referencia: `sim-liq-${id}`,
              liquidadaEn: '2026-11-22T10:05:00.000Z',
              liquidadaPor: OPERADOR_LIQUIDACION_ID,
              actualizadoEn: '2026-11-22T10:05:00.000Z'
            });
      return { cuerpo: { liquidacion: actual } };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    const tarjetaA = await within(panel).findByRole('article', {
      name: 'Liquidación #aaaaaaaa'
    });

    await usuario.click(
      within(tarjetaA).getByRole('button', { name: 'Pagar la liquidación #aaaaaaaa' })
    );
    const grupoA = await within(tarjetaA).findByRole('group', {
      name: 'Confirmar pago de la liquidación #aaaaaaaa'
    });
    await usuario.click(within(grupoA).getByRole('button', { name: 'Confirmar pago' }));

    const alerta = await within(tarjetaA).findByRole('alert');
    expect(alerta).toHaveTextContent('No se pudo registrar el pago.');
    expect(alerta).toHaveTextContent('ERROR_DEL_SERVIDOR');
    expect(within(tarjetaA).getByText('Pendiente')).toBeInTheDocument();

    await usuario.click(within(grupoA).getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() =>
      expect(within(tarjetaA).getByText('Liquidada', { selector: 'span' })).toBeInTheDocument()
    );
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);

    const tarjetaB = within(panel).getByRole('article', { name: 'Liquidación #bbbbbbbb' });
    await usuario.click(
      within(tarjetaB).getByRole('button', { name: 'Pagar la liquidación #bbbbbbbb' })
    );
    const grupoB = await within(tarjetaB).findByRole('group', {
      name: 'Confirmar pago de la liquidación #bbbbbbbb'
    });
    await usuario.click(within(grupoB).getByRole('button', { name: 'Confirmar pago' }));

    await waitFor(() =>
      expect(within(tarjetaB).getByText('Liquidada', { selector: 'span' })).toBeInTheDocument()
    );
    expect(claves).toHaveLength(3);
    expect(claves[2]).not.toBe(claves[1]);
  });

  it('muestra las líneas con importe, comisión y neto, sin datos de tarjeta', async () => {
    const liquidacion = crearLiquidacion();
    instalarLiquidaciones(() => ({
      liquidaciones: [liquidacion],
      siguienteCursor: null,
      total: 1
    }));
    const lineaConSecretos = {
      ...crearLineaLiquidacion(),
      detalle: 'auditoria-interna-de-la-linea',
      token: 'tok_visa_4242',
      pan: '4242424242424242',
      cvv: '123'
    } as LineaLiquidacion;
    const detallePedidos = instalarDetalle(() => ({
      cuerpo: { liquidacion, ordenes: [lineaConSecretos] }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirLiquidaciones(usuario);
    const tarjeta = await within(panel).findByRole('article', {
      name: 'Liquidación #aaaaaaaa'
    });

    await usuario.click(within(tarjeta).getByRole('button', { name: 'Ver líneas' }));

    const lineas = await within(tarjeta).findByRole('region', {
      name: 'Líneas de la liquidación #aaaaaaaa'
    });
    expect(detallePedidos).toEqual([LIQUIDACION_A]);
    expect(within(lineas).getByText(/\$\s*2\.035,00/)).toBeInTheDocument();
    expect(within(lineas).getByText(/\$\s*407,00/)).toBeInTheDocument();
    expect(within(lineas).getByText(/\$\s*1\.628,00/)).toBeInTheDocument();

    const texto = document.body.textContent ?? '';
    expect(texto).not.toContain('auditoria-interna-de-la-linea');
    expect(texto).not.toContain('tok_visa_4242');
    expect(texto).not.toContain('4242424242424242');
    expect(texto).not.toMatch(/\bpan\b/i);
    expect(texto).not.toMatch(/\bcvv\b/i);

    await usuario.click(within(tarjeta).getByRole('button', { name: 'Ocultar líneas' }));
    expect(
      within(tarjeta).queryByRole('region', { name: 'Líneas de la liquidación #aaaaaaaa' })
    ).not.toBeInTheDocument();
  });
});
