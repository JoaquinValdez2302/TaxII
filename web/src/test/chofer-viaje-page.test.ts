import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoSse } from '$lib/api/sse.js';
import type { Viaje } from '$lib/features/viajes/tipos.js';
import { CLIENTE_ID, VIAJE_ID, crearViaje } from './fixtures/despacho.js';
import { establecerParamsDePrueba, establecerRutaDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import ChoferViajePageHarness from './ChoferViajePageHarness.svelte';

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

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina() {
  return render(ChoferViajePageHarness, { props: { cliente: crearCliente() } });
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

function errorHttp(codigo: string, mensaje: string, estado: number, detalles?: unknown) {
  return HttpResponse.json(
    { error: { codigo, mensaje, detalles, requestId: `req-${codigo}` } },
    { status: estado }
  );
}

describe('viaje activo del chofer', () => {
  beforeEach(() => {
    sseMock.opciones = null;
    sseMock.llamadas = 0;
    establecerParamsDePrueba({ id: VIAJE_ID });
    establecerRutaDePrueba('/chofer/viaje/[id]');
  });

  it('carga el viaje asignado con sus acciones y sin datos del pasajero', async () => {
    instalarViaje(crearViaje());

    renderPagina();

    expect(await screen.findByText('Resumen')).toBeInTheDocument();
    expect(screen.getByText(/Av\. Origen 100/)).toBeInTheDocument();
    expect(screen.getByText(/Av\. Destino 200/)).toBeInTheDocument();
    expect(screen.getByText('Conductor asignado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Llegué al punto de retiro' })).toBeInTheDocument();
    expect(screen.queryByText(CLIENTE_ID)).not.toBeInTheDocument();
  });

  it('muestra 404 cuando el viaje no existe y no se suscribe', async () => {
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}`, () =>
        errorHttp('VIAJE_NO_ENCONTRADO', 'El viaje no existe.', 404)
      )
    );

    renderPagina();

    expect(await screen.findByText('No encontramos el viaje')).toBeInTheDocument();
    expect(screen.getByText('El viaje no existe.')).toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('muestra 403 para un viaje ajeno y no se suscribe', async () => {
    servidor.use(
      http.get(`*/api/viajes/${VIAJE_ID}`, () =>
        errorHttp('VIAJE_AJENO', 'No tenés acceso a este viaje.', 403)
      )
    );

    renderPagina();

    expect(await screen.findByText('No tenés acceso a este viaje')).toBeInTheDocument();
    expect(screen.getByText('No tenés acceso a este viaje.')).toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('aplica el snapshot y las transiciones SSE', async () => {
    instalarViaje(crearViaje());

    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();

    emitir(
      'snapshot',
      crearViaje({
        estado: 'arribado',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        codigoEmitido: true
      })
    );

    expect(await screen.findByLabelText('Código de verificación')).toBeInTheDocument();

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 3,
      tipo: 'viaje_iniciado',
      estadoAnterior: 'arribado',
      estadoNuevo: 'en_curso',
      motivo: null,
      creadoEn: '2026-01-01T10:03:00.000Z'
    });

    expect(await screen.findByText('Viaje en curso')).toBeInTheDocument();
    expect(screen.getByText('Viaje iniciado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Código de verificación')).not.toBeInTheDocument();
  });

  it('registra el arribo con Idempotency-Key y muestra el formulario de inicio', async () => {
    instalarViaje(crearViaje());

    let clave: string | null = null;
    let cuerpo: unknown = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/arribo`, async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({
          viaje: crearViaje({
            estado: 'arribado',
            arribadoEn: '2026-01-01T10:02:00.000Z'
          })
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Llegué al punto de retiro' }));

    expect(
      await screen.findByText(/Arribo registrado\. Ahora podés iniciar el viaje/)
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Código de verificación')).toBeInTheDocument();
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpo).toEqual({});
  });

  it('reintenta el arribo con la misma Idempotency-Key tras un error', async () => {
    instalarViaje(crearViaje());

    const claves: (string | null)[] = [];
    let intentos = 0;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/arribo`, ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        intentos += 1;
        if (intentos === 1) {
          return errorHttp('ERROR_DEL_SERVIDOR', 'Falla temporal del servidor.', 500);
        }
        return HttpResponse.json({
          viaje: crearViaje({ estado: 'arribado', arribadoEn: '2026-01-01T10:02:00.000Z' })
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Llegué al punto de retiro' }));
    expect(await screen.findByText('Falla temporal del servidor.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Llegué al punto de retiro' }));
    expect(await screen.findByLabelText('Código de verificación')).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });

  it('valida el código de 6 dígitos antes de llamar al backend', async () => {
    const conCodigo = crearViaje({
      estado: 'arribado',
      arribadoEn: '2026-01-01T10:02:00.000Z',
      codigoEmitido: true
    });
    instalarViaje(conCodigo);

    let llamadas = 0;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/inicio`, () => {
        llamadas += 1;
        return HttpResponse.json({ viaje: conCodigo });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Iniciar viaje' }));

    expect(
      await screen.findByText('Ingresá el código de 6 dígitos que te dio el pasajero.')
    ).toBeInTheDocument();
    expect(llamadas).toBe(0);
  });

  it('muestra el error del backend cuando el código es incorrecto', async () => {
    const conCodigo = crearViaje({
      estado: 'arribado',
      arribadoEn: '2026-01-01T10:02:00.000Z',
      codigoEmitido: true
    });
    instalarViaje(conCodigo);

    let cuerpo: unknown = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/inicio`, async ({ request }) => {
        cuerpo = await request.json();
        return errorHttp(
          'CODIGO_VERIFICACION_INVALIDO',
          'El código de verificación no es correcto. Intentos restantes: 4.',
          409
        );
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.type(await screen.findByLabelText('Código de verificación'), '111111');
    await usuario.click(screen.getByRole('button', { name: 'Iniciar viaje' }));

    expect(
      await screen.findByText('El código de verificación no es correcto. Intentos restantes: 4.')
    ).toBeInTheDocument();
    expect(cuerpo).toEqual({ codigoVerificacion: '111111' });
  });

  it('bloquea el inicio cuando se agotaron los intentos', async () => {
    instalarViaje(
      crearViaje({
        estado: 'arribado',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        codigoEmitido: true,
        inicioBloqueado: true
      })
    );

    renderPagina();

    expect(await screen.findByText(/Se agotaron los intentos de verificación/)).toBeInTheDocument();
    expect(screen.getByLabelText('Código de verificación')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Iniciar viaje' })).toBeDisabled();
  });

  it('inicia el viaje con el código e Idempotency-Key y pasa a en curso', async () => {
    const conCodigo = crearViaje({
      estado: 'arribado',
      arribadoEn: '2026-01-01T10:02:00.000Z',
      codigoEmitido: true
    });
    instalarViaje(conCodigo);

    let clave: string | null = null;
    let cuerpo: unknown = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/inicio`, async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({
          viaje: crearViaje({
            estado: 'en_curso',
            arribadoEn: '2026-01-01T10:02:00.000Z',
            iniciadoEn: '2026-01-01T10:03:00.000Z',
            codigoEmitido: true
          })
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.type(await screen.findByLabelText('Código de verificación'), '482913');
    await usuario.click(screen.getByRole('button', { name: 'Iniciar viaje' }));

    expect(await screen.findByText('Viaje iniciado. Buen viaje.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Finalizar viaje' })).toBeInTheDocument();
    expect(cuerpo).toEqual({ codigoVerificacion: '482913' });
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('prefija la distancia con la estimación y la envía sin escribirla', async () => {
    instalarViaje(
      crearViaje({
        estado: 'en_curso',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        iniciadoEn: '2026-01-01T10:03:00.000Z',
        codigoEmitido: true
      })
    );

    let cuerpo: unknown = null;
    let clave: string | null = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/finalizacion`, async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({
          viaje: crearViaje({
            estado: 'finalizado',
            iniciadoEn: '2026-01-01T10:03:00.000Z',
            finalizadoEn: '2026-01-01T10:20:00.000Z',
            recorrido: {
              distanciaMetros: 2100,
              duracionSegundos: 1020,
              observaciones: 'Sin novedades.'
            }
          })
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    const distancia = await screen.findByLabelText('Distancia recorrida (metros)');
    await waitFor(() => expect(distancia).toHaveValue('2100'));

    await usuario.type(screen.getByLabelText('Duración (segundos, opcional)'), '1020');
    await usuario.type(screen.getByLabelText('Observaciones (opcional)'), 'Sin novedades.');
    await usuario.click(screen.getByRole('button', { name: 'Finalizar viaje' }));

    expect(await screen.findByText('Viaje finalizado correctamente.')).toBeInTheDocument();
    expect(cuerpo).toEqual({
      distanciaMetros: 2100,
      duracionSegundos: 1020,
      observaciones: 'Sin novedades.'
    });
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(await screen.findByRole('link', { name: 'Volver a ofertas' })).toBeInTheDocument();
    await waitFor(() => expect(sseMock.opciones?.signal?.aborted).toBe(true));
  });

  it('valida la distancia vacía y envía el valor escrito por el conductor', async () => {
    instalarViaje(
      crearViaje({
        estado: 'en_curso',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        iniciadoEn: '2026-01-01T10:03:00.000Z',
        codigoEmitido: true
      })
    );

    let cuerpo: unknown = null;
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/finalizacion`, async ({ request }) => {
        cuerpo = await request.json();
        return HttpResponse.json({
          viaje: crearViaje({
            estado: 'finalizado',
            iniciadoEn: '2026-01-01T10:03:00.000Z',
            finalizadoEn: '2026-01-01T10:20:00.000Z',
            recorrido: {
              distanciaMetros: 2450,
              duracionSegundos: 1020,
              observaciones: null
            }
          })
        });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    const distancia = await screen.findByLabelText('Distancia recorrida (metros)');
    await waitFor(() => expect(distancia).toHaveValue('2100'));

    await usuario.clear(distancia);
    await usuario.click(screen.getByRole('button', { name: 'Finalizar viaje' }));

    expect(await screen.findByText('Ingresá la distancia recorrida.')).toBeInTheDocument();
    expect(cuerpo).toBeNull();

    await usuario.type(distancia, '2450');
    await usuario.click(screen.getByRole('button', { name: 'Finalizar viaje' }));

    expect(await screen.findByText('Viaje finalizado correctamente.')).toBeInTheDocument();
    expect(cuerpo).toEqual({
      distanciaMetros: 2450,
      observaciones: null
    });
  });

  it('no prefija la distancia cuando la estimación es cero', async () => {
    instalarViaje(
      crearViaje({
        estado: 'en_curso',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        iniciadoEn: '2026-01-01T10:03:00.000Z',
        codigoEmitido: true,
        estimacion: { distanciaMetros: 0, duracionSegundos: 0 }
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByRole('button', { name: 'Finalizar viaje' })).toBeInTheDocument();
    const distancia = screen.getByLabelText('Distancia recorrida (metros)');
    expect(distancia).toHaveValue('');

    await usuario.click(screen.getByRole('button', { name: 'Finalizar viaje' }));
    expect(await screen.findByText('Ingresá la distancia recorrida.')).toBeInTheDocument();
  });

  it('no se rompe si el viaje en curso no trae estimación', async () => {
    const sinEstimacion = {
      ...crearViaje({
        estado: 'en_curso',
        arribadoEn: '2026-01-01T10:02:00.000Z',
        iniciadoEn: '2026-01-01T10:03:00.000Z',
        codigoEmitido: true
      }),
      estimacion: null
    } as unknown as Viaje;
    instalarViaje(sinEstimacion);

    renderPagina();

    expect(await screen.findByText('Sin estimación')).toBeInTheDocument();
    expect(screen.getByLabelText('Distancia recorrida (metros)')).toHaveValue('');
  });

  it('cancela con motivo, Idempotency-Key y muestra solicitudReabierta', async () => {
    instalarViaje(crearViaje());

    let clave: string | null = null;
    let cuerpo: unknown = null;
    const cancelado = crearViaje({
      estado: 'cancelado',
      canceladoEn: '2026-01-01T10:04:00.000Z',
      canceladoPor: 'conductor',
      motivoCancelacion: 'Problema mecánico'
    });
    servidor.use(
      http.post(`*/api/viajes/${VIAJE_ID}/cancelacion-conductor`, async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({ viaje: cancelado, solicitudReabierta: true });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(await screen.findByRole('button', { name: 'Cancelar viaje' }));
    await usuario.type(screen.getByLabelText('Motivo de la cancelación'), 'Problema mecánico');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(
      await screen.findByText('Cancelaste el viaje. La solicitud volvió a búsqueda de conductor.')
    ).toBeInTheDocument();
    expect(screen.getByText('Motivo: Problema mecánico')).toBeInTheDocument();
    expect(cuerpo).toEqual({ motivo: 'Problema mecánico' });
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('no abre SSE si el viaje ya es terminal y muestra el resumen', async () => {
    instalarViaje(
      crearViaje({
        estado: 'finalizado',
        iniciadoEn: '2026-01-01T10:03:00.000Z',
        finalizadoEn: '2026-01-01T10:20:00.000Z',
        recorrido: {
          distanciaMetros: 2450,
          duracionSegundos: 1020,
          observaciones: 'Sin novedades.'
        }
      })
    );

    renderPagina();

    expect(await screen.findByText('Finalizado')).toBeInTheDocument();
    expect(screen.getByText('El viaje finalizó correctamente.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a ofertas' })).toBeInTheDocument();
    expect(sseMock.llamadas).toBe(0);
  });

  it('aborta SSE al recibir una transición terminal', async () => {
    instalarViaje(crearViaje());

    renderPagina();

    await screen.findByText('Resumen');
    await esperarSuscripcion();
    const signal = sseMock.opciones?.signal;
    expect(signal?.aborted).toBe(false);

    transicion({
      viajeId: VIAJE_ID,
      secuencia: 4,
      tipo: 'viaje_cancelado',
      estadoAnterior: 'asignado',
      estadoNuevo: 'cancelado',
      motivo: 'El pasajero canceló el viaje.',
      creadoEn: '2026-01-01T10:04:00.000Z',
      canceladoPor: 'cliente'
    });

    expect(await screen.findByText('El pasajero canceló el viaje.')).toBeInTheDocument();
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(screen.queryByRole('button', { name: 'Cancelar viaje' })).not.toBeInTheDocument();
  });
});
