import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { goto } from '$app/navigation';
import type { CotizacionIncorporacion, PasajeroViaje } from '$lib/features/viajes/tipos.js';
import { establecerRutaDePrueba, establecerUrlDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import CompartidosPageHarness from './CompartidosPageHarness.svelte';

const VIAJE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PASAJERO_ID = '00000000-0000-4000-8000-000000000001';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' };
const DESTINO = { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' };

function crearCotizacion(
  overrides: Partial<CotizacionIncorporacion> = {}
): CotizacionIncorporacion {
  return {
    importe: 920.5,
    moneda: 'ARS',
    origen: 'tarifas',
    reglaReparto: 'partes_iguales',
    desvioMetros: 850,
    demoraSegundos: 240,
    cantidadPasajeros: 2,
    capacidadPasajeros: 4,
    lugaresDisponibles: 2,
    ...overrides
  };
}

function crearPasajero(overrides: Partial<PasajeroViaje> = {}): PasajeroViaje {
  return {
    id: '00000000-0000-4000-8000-000000000601',
    viajeId: VIAJE_ID,
    clienteUsuarioId: PASAJERO_ID,
    principal: false,
    origen: ORIGEN,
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
    incorporadoEn: '2026-01-01T10:05:00.000Z',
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

function errorDeViaje() {
  return HttpResponse.json(
    {
      error: {
        codigo: 'VIAJE_NO_ENCONTRADO',
        mensaje: 'El viaje no existe.',
        requestId: 'prueba-404'
      }
    },
    { status: 404 }
  );
}

function renderPagina(): void {
  render(CompartidosPageHarness, { props: { cliente: crearCliente() } });
}

/**
 * Los puntos se eligen en el mapa. Con el mock de Leaflet de arriba, el `import()` dinámico
 * resuelve a un objeto vacío, `L.map` no existe, el componente cae en su camino degradado y
 * aparecen los campos de coordenadas. Ese fallo ocurre después de un tick, así que hay que
 * esperarlo: con `getByLabelText` la consulta corría antes.
 */
async function camposDegradados(): Promise<void> {
  await screen.findByLabelText('Origen: latitud');
}

async function completarFormulario(usuario: UserEvent, viajeId = VIAJE_ID): Promise<void> {
  const campoViaje = screen.getByLabelText('Identificador del viaje');
  await usuario.clear(campoViaje);
  await usuario.type(campoViaje, viajeId);
  await camposDegradados();
  await usuario.type(screen.getByLabelText('Origen: latitud'), String(ORIGEN.latitud));
  await usuario.type(screen.getByLabelText('Origen: longitud'), String(ORIGEN.longitud));
  await usuario.type(screen.getByLabelText('Destino: latitud'), String(DESTINO.latitud));
  await usuario.type(screen.getByLabelText('Destino: longitud'), String(DESTINO.longitud));
}

describe('página de viajes compartidos', () => {
  beforeEach(() => {
    establecerUrlDePrueba('/pasajero/compartidos');
    establecerRutaDePrueba('/pasajero/compartidos');
    servidor.use(
      http.get('*/api/clientes/me/direcciones', () => HttpResponse.json({ direcciones: [] }))
    );
  });

  it('bloquea la cotización con un UUID inválido y con coordenadas faltantes', async () => {
    let cotizaciones = 0;
    servidor.use(
      http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () => {
        cotizaciones += 1;
        return HttpResponse.json({ cotizacion: crearCotizacion() });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));
    expect(await screen.findByText('Ingresá el identificador del viaje.')).toBeInTheDocument();
    expect(screen.getAllByText('Falta marcar el punto en el mapa.')).toHaveLength(2);
    expect(cotizaciones).toBe(0);

    await usuario.type(screen.getByLabelText('Identificador del viaje'), 'no-es-un-uuid');
    await camposDegradados();
    await usuario.type(screen.getByLabelText('Origen: latitud'), String(ORIGEN.latitud));
    await usuario.type(screen.getByLabelText('Origen: longitud'), String(ORIGEN.longitud));
    await usuario.type(screen.getByLabelText('Destino: latitud'), String(DESTINO.latitud));
    await usuario.type(screen.getByLabelText('Destino: longitud'), String(DESTINO.longitud));
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));

    expect(
      await screen.findByText('El identificador del viaje no es un UUID válido.')
    ).toBeInTheDocument();
    expect(cotizaciones).toBe(0);

    const campoViaje = screen.getByLabelText('Identificador del viaje');
    await usuario.clear(campoViaje);
    await usuario.type(campoViaje, VIAJE_ID);
    await usuario.clear(screen.getByLabelText('Origen: latitud'));
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));

    expect(await screen.findByText('Falta marcar el punto en el mapa.')).toBeInTheDocument();
    expect(cotizaciones).toBe(0);
  });

  it('cotiza el desvío, la demora y los lugares antes de habilitar la incorporación', async () => {
    let cuerpoCotizacion: unknown = null;
    servidor.use(
      http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', async ({ request }) => {
        cuerpoCotizacion = await request.json();
        return HttpResponse.json({ cotizacion: crearCotizacion() });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));

    expect(await screen.findByText('Importe por pasajero')).toBeInTheDocument();
    expect(screen.getByText(/920,50/)).toBeInTheDocument();
    expect(screen.getByText('Partes iguales entre pasajeros')).toBeInTheDocument();
    expect(screen.getByText('+850 m')).toBeInTheDocument();
    expect(screen.getByText('+4 min')).toBeInTheDocument();
    expect(screen.getByText('2 de 4')).toBeInTheDocument();
    expect(screen.getByText('Lugares libres después').nextElementSibling).toHaveTextContent('2');

    expect(cuerpoCotizacion).toEqual({
      origen: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, direccion: null },
      destino: { latitud: DESTINO.latitud, longitud: DESTINO.longitud, direccion: null }
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sumarme' })).toBeEnabled());
  });
  it('envía la incorporación con Idempotency-Key y redirige al viaje', async () => {
    let clave: string | null = null;
    let cuerpo: unknown = null;
    servidor.use(
      http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () =>
        HttpResponse.json({ cotizacion: crearCotizacion() })
      ),
      http.post('*/api/viajes/:viajeId/pasajeros', async ({ request }) => {
        clave = request.headers.get('Idempotency-Key');
        cuerpo = await request.json();
        return HttpResponse.json({ pasajero: crearPasajero() }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));
    await screen.findByText('Importe por pasajero');
    await usuario.click(screen.getByRole('button', { name: 'Sumarme' }));

    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/pasajero/viaje/${VIAJE_ID}`));
    expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cuerpo).toEqual({
      origen: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, direccion: null },
      destino: { latitud: DESTINO.latitud, longitud: DESTINO.longitud, direccion: null }
    });
  });

  const CONFLICTOS: ReadonlyArray<readonly [string, string]> = [
    [
      'RUTA_INCOMPATIBLE',
      'El desvío o la demora superan el máximo permitido para este viaje. Probá con un origen o destino más cercano a la ruta actual.'
    ],
    ['VIAJE_SIN_CAPACIDAD', 'El auto ya no tiene lugares disponibles para este viaje.'],
    ['YA_ES_PASAJERO', 'Ya sos pasajero de este viaje.'],
    [
      'CLIENTE_CON_VIAJE_ACTIVO',
      'Ya participás de otro viaje activo. Terminá o cancelá ese viaje antes de sumarte a otro.'
    ]
  ];

  for (const [codigo, mensaje] of CONFLICTOS) {
    it(`explica el conflicto ${codigo} sin reintentar la incorporación`, async () => {
      servidor.use(
        http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () =>
          HttpResponse.json({ cotizacion: crearCotizacion() })
        ),
        http.post('*/api/viajes/:viajeId/pasajeros', () =>
          HttpResponse.json(
            { error: { codigo, mensaje: 'Conflicto de incorporación.', requestId: 'req-409' } },
            { status: 409 }
          )
        )
      );

      const usuario = userEvent.setup();
      renderPagina();
      await completarFormulario(usuario);
      await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));
      await screen.findByText('Importe por pasajero');
      await usuario.click(screen.getByRole('button', { name: 'Sumarme' }));

      expect(await screen.findByText(mensaje)).toBeInTheDocument();
      expect(goto).not.toHaveBeenCalled();
    });
  }

  it('conserva la Idempotency-Key cuando la incorporación falla y se reintenta', async () => {
    const claves: Array<string | null> = [];
    servidor.use(
      http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () =>
        HttpResponse.json({ cotizacion: crearCotizacion() })
      ),
      http.post('*/api/viajes/:viajeId/pasajeros', ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        if (claves.length === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'RUTA_INCOMPATIBLE',
                mensaje: 'El desvío supera el máximo permitido.',
                requestId: 'req-409'
              }
            },
            { status: 409 }
          );
        }
        return HttpResponse.json({ pasajero: crearPasajero() }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();
    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));
    await screen.findByText('Importe por pasajero');

    await usuario.click(screen.getByRole('button', { name: 'Sumarme' }));
    expect(
      await screen.findByText(/superan el máximo permitido para este viaje/)
    ).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Sumarme' }));
    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/pasajero/viaje/${VIAJE_ID}`));

    expect(claves).toHaveLength(2);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(claves[1]).toBe(claves[0]);
  });

  it('precarga el viaje desde el enlace compartido', async () => {
    establecerUrlDePrueba(`/pasajero/compartidos?viaje=${VIAJE_ID}`);
    let viajeCotizado = '';
    servidor.use(
      http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', ({ params }) => {
        viajeCotizado = String(params.viajeId);
        return HttpResponse.json({ cotizacion: crearCotizacion() });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(screen.getByLabelText('Identificador del viaje')).toHaveValue(VIAJE_ID);
    expect(
      screen.getByText('Cargamos el identificador desde el enlace que compartieron.')
    ).toBeInTheDocument();

    await camposDegradados();
    await usuario.type(screen.getByLabelText('Origen: latitud'), String(ORIGEN.latitud));
    await usuario.type(screen.getByLabelText('Origen: longitud'), String(ORIGEN.longitud));
    await usuario.type(screen.getByLabelText('Destino: latitud'), String(DESTINO.latitud));
    await usuario.type(screen.getByLabelText('Destino: longitud'), String(DESTINO.longitud));
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));

    expect(await screen.findByText('Importe por pasajero')).toBeInTheDocument();
    expect(viajeCotizado).toBe(VIAJE_ID);
  });

  it('explica un identificador inexistente al cotizar', async () => {
    servidor.use(http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () => errorDeViaje()));

    const usuario = userEvent.setup();
    renderPagina();
    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Cotizar' }));

    expect(
      await screen.findByText(
        'No encontramos un viaje con ese identificador. Pedile al pasajero principal que te comparta el enlace otra vez.'
      )
    ).toBeInTheDocument();
  });
});
