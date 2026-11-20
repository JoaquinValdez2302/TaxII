import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Usuario } from '$lib/api/tipos.js';
import { CLAVE_PERFIL_CLIENTE, CLAVE_PREFERENCIAS } from '$lib/features/clientes/queries.js';
import type {
  DireccionFrecuente,
  EstadoCuentaCliente,
  PerfilCliente,
  PreferenciasCliente,
  RespuestaPerfilCliente
} from '$lib/features/clientes/tipos.js';
import { servidor } from './servidor.js';
import ClientesPageHarness from './ClientesPageHarness.svelte';

const USUARIO: Usuario = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'pasajero@ejemplo.com',
  nombre: 'Pasajero de Prueba',
  rol: 'pasajero',
  estado: 'activo',
  creadoEn: '2026-01-01T00:00:00.000Z'
};

const PERFIL: PerfilCliente = {
  id: '00000000-0000-4000-8000-000000000100',
  usuarioId: USUARIO.id,
  telefono: '+54 11 5555-1234',
  fechaNacimiento: '1990-01-02',
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-02T00:00:00.000Z'
};

const ESTADO: EstadoCuentaCliente = {
  usuarioId: USUARIO.id,
  estado: 'activo',
  bloqueado: false,
  perfilExiste: true
};

const CASA: DireccionFrecuente = {
  id: '00000000-0000-4000-8000-000000000200',
  clienteId: PERFIL.id,
  etiqueta: 'Casa',
  direccion: 'Av. Siempre Viva 742',
  tipo: 'ambos',
  latitud: null,
  longitud: null,
  favorita: false,
  ultimoUsoEn: null,
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

const PREFERENCIAS: PreferenciasCliente = {
  clienteId: PERFIL.id,
  tipoVehiculo: 'cualquiera',
  canalComunicacion: 'email',
  requiereAccesibilidad: false,
  detalleAccesibilidad: null,
  actualizadoEn: null
};

function respuesta404Perfil() {
  return HttpResponse.json(
    {
      error: {
        codigo: 'PERFIL_NO_ENCONTRADO',
        mensaje: 'No existe un perfil para este cliente.',
        requestId: 'req-perfil'
      }
    },
    { status: 404 }
  );
}

function instalarBase({
  perfil,
  estado = ESTADO,
  direcciones,
  preferencias
}: {
  perfil: RespuestaPerfilCliente | null;
  estado?: EstadoCuentaCliente;
  direcciones: DireccionFrecuente[] | null;
  preferencias: PreferenciasCliente | null;
}): void {
  servidor.use(
    http.get('*/api/clientes/me', () =>
      perfil ? HttpResponse.json(perfil) : respuesta404Perfil()
    ),
    http.get('*/api/clientes/me/estado-cuenta', () => HttpResponse.json(estado)),
    http.get('*/api/clientes/me/direcciones', () =>
      direcciones ? HttpResponse.json({ direcciones }) : respuesta404Perfil()
    ),
    http.get('*/api/clientes/me/preferencias', () =>
      preferencias ? HttpResponse.json({ preferencias }) : respuesta404Perfil()
    )
  );
}

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPagina(cliente: QueryClient): void {
  render(ClientesPageHarness, { props: { cliente } });
}

describe('página de perfil del pasajero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra el formulario de creación cuando el perfil todavía no existe', async () => {
    instalarBase({
      perfil: null,
      estado: { ...ESTADO, perfilExiste: false },
      direcciones: null,
      preferencias: null
    });

    let clavePerfil: string | null = null;
    let cuerpoPerfil: unknown = null;
    const perfilCreado: PerfilCliente = {
      ...PERFIL,
      telefono: '+54 11 4444-0000',
      fechaNacimiento: '1990-01-02'
    };

    servidor.use(
      http.put('*/api/clientes/me', async ({ request }) => {
        clavePerfil = request.headers.get('Idempotency-Key');
        cuerpoPerfil = await request.json();
        return HttpResponse.json({ usuario: USUARIO, perfil: perfilCreado });
      })
    );

    const cliente = crearCliente();
    const usuario = userEvent.setup();
    renderPagina(cliente);

    expect(await screen.findByRole('heading', { name: 'Crear perfil' })).toBeInTheDocument();
    await usuario.type(screen.getByLabelText('Teléfono'), '+54 11 4444-0000');
    await usuario.type(screen.getByLabelText('Fecha de nacimiento'), '1990-01-02');
    await usuario.click(screen.getByRole('button', { name: 'Crear perfil' }));

    expect(await screen.findByText('Perfil guardado correctamente.')).toBeInTheDocument();
    expect(cuerpoPerfil).toEqual({
      telefono: '+54 11 4444-0000',
      fechaNacimiento: '1990-01-02'
    });
    expect(clavePerfil).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cliente.getQueryData(CLAVE_PERFIL_CLIENTE)).toEqual({
      usuario: USUARIO,
      perfil: perfilCreado
    });
    expect(await screen.findByRole('heading', { name: 'Perfil' })).toBeInTheDocument();
  });

  it('actualiza el perfil existente y refresca la caché', async () => {
    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      direcciones: [CASA],
      preferencias: PREFERENCIAS
    });

    let clavePerfil: string | null = null;
    const perfilActualizado: PerfilCliente = { ...PERFIL, telefono: '+54 11 9999-0000' };

    servidor.use(
      http.put('*/api/clientes/me', ({ request }) => {
        clavePerfil = request.headers.get('Idempotency-Key');
        return HttpResponse.json({ usuario: USUARIO, perfil: perfilActualizado });
      })
    );

    const cliente = crearCliente();
    const usuario = userEvent.setup();
    renderPagina(cliente);

    const telefono = await screen.findByLabelText('Teléfono');
    await waitFor(() => expect(telefono).toHaveValue(PERFIL.telefono));
    await usuario.clear(telefono);
    await usuario.type(telefono, '+54 11 9999-0000');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Perfil guardado correctamente.')).toBeInTheDocument();
    expect(clavePerfil).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(cliente.getQueryData(CLAVE_PERFIL_CLIENTE)).toEqual({
      usuario: USUARIO,
      perfil: perfilActualizado
    });
  });

  it('valida en el cliente y muestra los errores de campo del backend', async () => {
    instalarBase({
      perfil: null,
      estado: { ...ESTADO, perfilExiste: false },
      direcciones: null,
      preferencias: null
    });

    let peticionesPut = 0;
    servidor.use(
      http.put('*/api/clientes/me', () => {
        peticionesPut += 1;
        return HttpResponse.json(
          {
            error: {
              codigo: 'TELEFONO_INVALIDO',
              mensaje: 'El teléfono no es válido.',
              detalles: [{ campo: 'telefono', mensaje: 'El teléfono no es válido.' }],
              requestId: 'req-telefono'
            }
          },
          { status: 400 }
        );
      })
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    await screen.findByRole('heading', { name: 'Crear perfil' });
    await usuario.type(screen.getByLabelText('Teléfono'), '123');
    await usuario.click(screen.getByRole('button', { name: 'Crear perfil' }));

    expect(
      await screen.findByText('Usá entre 6 y 20 caracteres con al menos 6 dígitos.')
    ).toBeInTheDocument();
    expect(peticionesPut).toBe(0);

    const telefono = screen.getByLabelText('Teléfono');
    await usuario.clear(telefono);
    await usuario.type(telefono, '+54 11 5555-1234');
    await usuario.click(screen.getByRole('button', { name: 'Crear perfil' }));

    const mensajes = await screen.findAllByText('El teléfono no es válido.');
    expect(mensajes.length).toBeGreaterThan(0);
    expect(peticionesPut).toBe(1);
  });

  it('lista, crea, edita, marca favorita y elimina direcciones', async () => {
    let direcciones: DireccionFrecuente[] = [CASA];

    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      direcciones: [CASA],
      preferencias: PREFERENCIAS
    });

    servidor.use(
      http.get('*/api/clientes/me/direcciones', () => HttpResponse.json({ direcciones })),
      http.post('*/api/clientes/me/direcciones', async ({ request }) => {
        const clave = request.headers.get('Idempotency-Key');
        expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        const cuerpo = (await request.json()) as {
          etiqueta: string;
          direccion: string;
          tipo?: DireccionFrecuente['tipo'];
          favorita?: boolean;
        };
        const nueva: DireccionFrecuente = {
          ...CASA,
          id: '00000000-0000-4000-8000-000000000201',
          etiqueta: cuerpo.etiqueta,
          direccion: cuerpo.direccion,
          tipo: cuerpo.tipo ?? 'ambos',
          favorita: cuerpo.favorita ?? false
        };
        direcciones = [...direcciones, nueva];
        return HttpResponse.json({ direccion: nueva }, { status: 201 });
      }),
      http.patch('*/api/clientes/me/direcciones/:direccionId', async ({ request, params }) => {
        const cuerpo = (await request.json()) as Partial<DireccionFrecuente>;
        const id = String(params.direccionId);
        direcciones = direcciones.map((direccion) =>
          direccion.id === id ? { ...direccion, ...cuerpo } : direccion
        );
        const actualizada = direcciones.find((direccion) => direccion.id === id);
        return HttpResponse.json({ direccion: actualizada });
      }),
      http.delete('*/api/clientes/me/direcciones/:direccionId', ({ params }) => {
        const id = String(params.direccionId);
        direcciones = direcciones.filter((direccion) => direccion.id !== id);
        return new HttpResponse(null, { status: 204 });
      })
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    expect(await screen.findByText('Casa')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Marcar Casa como favorita' }));
    expect(await screen.findByRole('button', { name: 'Quitar Casa de favoritas' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    await usuario.click(screen.getByRole('button', { name: 'Agregar dirección' }));
    const formNuevo = screen.getByRole('form', { name: 'Nueva dirección frecuente' });
    await usuario.type(within(formNuevo).getByLabelText('Etiqueta'), 'Trabajo');
    await usuario.type(within(formNuevo).getByLabelText('Dirección'), 'Calle 123');
    await usuario.click(within(formNuevo).getByRole('button', { name: 'Agregar dirección' }));

    expect(await screen.findByText('Trabajo')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Editar Trabajo' }));
    const formEditar = screen.getByRole('form', { name: 'Editar dirección frecuente' });
    const campoDireccion = within(formEditar).getByLabelText('Dirección');
    await usuario.clear(campoDireccion);
    await usuario.type(campoDireccion, 'Calle 456');
    await usuario.click(within(formEditar).getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Calle 456')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Eliminar Trabajo' }));
    await usuario.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    await waitFor(() => {
      expect(screen.queryByText('Trabajo')).not.toBeInTheDocument();
    });
  });

  it('muestra el error 409 del backend al repetir una etiqueta de dirección', async () => {
    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      direcciones: [CASA],
      preferencias: PREFERENCIAS
    });

    servidor.use(
      http.post('*/api/clientes/me/direcciones', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'DIRECCION_ETIQUETA_DUPLICADA',
              mensaje: 'Ya existe una dirección con esa etiqueta.',
              requestId: 'req-duplicada'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderPagina(crearCliente());

    await screen.findByText('Casa');
    await usuario.click(screen.getByRole('button', { name: 'Agregar dirección' }));
    const form = screen.getByRole('form', { name: 'Nueva dirección frecuente' });
    await usuario.type(within(form).getByLabelText('Etiqueta'), 'Casa');
    await usuario.type(within(form).getByLabelText('Dirección'), 'Otra dirección');
    await usuario.click(within(form).getByRole('button', { name: 'Agregar dirección' }));

    expect(
      await screen.findByText('Ya existe una dirección con esa etiqueta.')
    ).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Nueva dirección frecuente' })).toBeInTheDocument();
  });

  it('muestra el límite de direcciones frecuentes del backend', async () => {
    const direccionesLlenas = Array.from({ length: 20 }, (_, indice) => ({
      ...CASA,
      id: `00000000-0000-4000-8000-00000000${String(indice).padStart(4, '0')}`,
      etiqueta: `Dirección ${indice + 1}`
    }));

    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      direcciones: direccionesLlenas,
      preferencias: PREFERENCIAS
    });

    renderPagina(crearCliente());

    expect(
      await screen.findByText(
        'Alcanzaste el máximo de 20 direcciones frecuentes. Eliminá una para agregar otra.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar dirección' })).toBeDisabled();
  });

  it('carga y guarda las preferencias del cliente', async () => {
    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      direcciones: [],
      preferencias: PREFERENCIAS
    });

    let cuerpoGuardado: unknown = null;
    const preferenciasActualizadas: PreferenciasCliente = {
      ...PREFERENCIAS,
      tipoVehiculo: 'auto',
      canalComunicacion: 'push',
      requiereAccesibilidad: true,
      detalleAccesibilidad: 'Necesito rampa',
      actualizadoEn: '2026-01-03T00:00:00.000Z'
    };

    servidor.use(
      http.put('*/api/clientes/me/preferencias', async ({ request }) => {
        cuerpoGuardado = await request.json();
        return HttpResponse.json({ preferencias: preferenciasActualizadas });
      })
    );

    const cliente = crearCliente();
    const usuario = userEvent.setup();
    renderPagina(cliente);

    const tipo = await screen.findByLabelText('Tipo de vehículo');
    await usuario.selectOptions(tipo, 'auto');
    await usuario.selectOptions(screen.getByLabelText('Canal de comunicación'), 'push');
    await usuario.click(screen.getByRole('checkbox', { name: /Requiero accesibilidad/ }));
    await usuario.type(
      screen.getByLabelText('Detalle de accesibilidad (opcional)'),
      'Necesito rampa'
    );
    await usuario.click(screen.getByRole('button', { name: 'Guardar preferencias' }));

    expect(await screen.findByText('Preferencias guardadas correctamente.')).toBeInTheDocument();
    expect(cuerpoGuardado).toEqual({
      tipoVehiculo: 'auto',
      canalComunicacion: 'push',
      requiereAccesibilidad: true,
      detalleAccesibilidad: 'Necesito rampa'
    });
    expect(cliente.getQueryData(CLAVE_PREFERENCIAS)).toEqual(preferenciasActualizadas);
  });

  it('muestra el estado bloqueado de la cuenta', async () => {
    instalarBase({
      perfil: { usuario: USUARIO, perfil: PERFIL },
      estado: { ...ESTADO, estado: 'bloqueado', bloqueado: true, perfilExiste: true },
      direcciones: [CASA],
      preferencias: PREFERENCIAS
    });

    renderPagina(crearCliente());

    expect(
      await screen.findByText(
        'Tu cuenta está bloqueada. Contactá a un operador o administrador para revisar tu situación.'
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText('Bloqueada').length).toBeGreaterThan(0);
  });
});
