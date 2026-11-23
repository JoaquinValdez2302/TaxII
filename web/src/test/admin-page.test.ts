import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type {
  ConductorAdministracion,
  PerfilConductor,
  VehiculoAdministracion,
  VehiculoConductor
} from '$lib/features/admin/tipos.js';
import AdminPageHarness from './AdminPageHarness.svelte';
import { servidor } from './servidor.js';

const CONDUCTOR_ID = '11111111-1111-4111-8111-111111111111';
const CONDUCTOR_ID_2 = '22222222-2222-4222-8222-222222222222';
const VEHICULO_ID = '33333333-3333-4333-8333-333333333333';
const CONDUCTOR_ID_VEHICULO = '44444444-4444-4444-8444-444444444444';

function crearConductor(overrides: Partial<ConductorAdministracion> = {}): ConductorAdministracion {
  return {
    usuarioId: CONDUCTOR_ID,
    nombre: 'Ana Chofer',
    email: 'ana@taxii.test',
    telefono: '+54 11 5555-1234',
    estadoUsuario: 'activo',
    estadoHabilitacion: 'pendiente',
    motivoHabilitacion: null,
    estadoOperativo: 'desconectado',
    licenciaVigente: true,
    vehiculos: 2,
    vehiculosPendientes: 1,
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:00:00.000Z',
    ...overrides
  };
}

function crearVehiculo(overrides: Partial<VehiculoAdministracion> = {}): VehiculoAdministracion {
  return {
    id: VEHICULO_ID,
    conductorUsuarioId: CONDUCTOR_ID_VEHICULO,
    conductorNombre: 'Ana Chofer',
    tipo: 'auto',
    patente: 'AB123CD',
    marca: 'Toyota',
    modelo: 'Corolla',
    anio: 2022,
    capacidadPasajeros: 4,
    accesible: false,
    estadoHabilitacion: 'pendiente',
    motivoHabilitacion: null,
    licenciaVigente: true,
    seguroVigente: true,
    cedulaVigente: false,
    documentacionCompleta: false,
    creadoEn: '2026-01-02T10:00:00.000Z',
    actualizadoEn: '2026-01-02T10:00:00.000Z',
    ...overrides
  };
}

function perfilDe(
  conductor: ConductorAdministracion,
  overrides: Partial<PerfilConductor> = {}
): PerfilConductor {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    usuarioId: conductor.usuarioId,
    telefono: conductor.telefono,
    biografia: null,
    estadoHabilitacion: 'habilitado',
    motivoHabilitacion: 'Documentación revisada',
    estadoOperativo: conductor.estadoOperativo,
    vehiculoActivoId: null,
    creadoEn: conductor.creadoEn,
    actualizadoEn: '2026-01-03T10:00:00.000Z',
    ...overrides
  };
}

function vehiculoConductorDe(
  vehiculo: VehiculoAdministracion,
  overrides: Partial<VehiculoConductor> = {}
): VehiculoConductor {
  return {
    id: vehiculo.id,
    conductorId: '66666666-6666-4666-8666-666666666666',
    tipo: vehiculo.tipo,
    patente: vehiculo.patente,
    marca: vehiculo.marca,
    modelo: vehiculo.modelo,
    anio: vehiculo.anio,
    capacidadPasajeros: vehiculo.capacidadPasajeros,
    accesible: vehiculo.accesible,
    estadoHabilitacion: 'habilitado',
    motivoHabilitacion: 'Documentación revisada',
    creadoEn: vehiculo.creadoEn,
    actualizadoEn: '2026-01-03T10:00:00.000Z',
    ...overrides
  };
}

interface RespuestaMsw {
  cuerpo: Record<string, unknown>;
  estado?: number;
}

function instalarConductores(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/admin/conductores', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      const { cuerpo, estado = 200 } = responder(url);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return pedidos;
}

function instalarVehiculos(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/admin/vehiculos', ({ request }) => {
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
  render(AdminPageHarness, { props: { cliente } });
  return cliente;
}

async function abrirRevisionConductor(
  usuario: ReturnType<typeof userEvent.setup>
): Promise<HTMLElement> {
  await usuario.click(
    await screen.findByRole('button', { name: /Revisar habilitación de Ana Chofer/ })
  );
  return screen.findByRole('form', { name: 'Revisar habilitación del conductor' });
}

async function abrirRevisionVehiculo(
  usuario: ReturnType<typeof userEvent.setup>
): Promise<HTMLElement> {
  await usuario.click(
    await screen.findByRole('button', { name: /Revisar habilitación de AB123CD/ })
  );
  return screen.findByRole('form', { name: 'Revisar habilitación del vehículo' });
}

async function completarYEnviar(
  usuario: ReturnType<typeof userEvent.setup>,
  formulario: HTMLElement,
  motivo: string,
  estado?: string
): Promise<void> {
  if (estado) {
    await usuario.selectOptions(within(formulario).getByLabelText('Nuevo estado'), estado);
  }
  await usuario.type(within(formulario).getByLabelText('Motivo de la decisión'), motivo);
  await usuario.click(within(formulario).getByRole('button', { name: 'Guardar decisión' }));
}

describe('panel de administración', () => {
  it('carga la cola de conductores pendientes con los filtros por defecto', async () => {
    const pedidos = instalarConductores(() => ({
      cuerpo: { conductores: [crearConductor()], siguienteCursor: null, total: 1 }
    }));

    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Ana Chofer' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Administración' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Conductores' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: 'Vehículos' })).toHaveAttribute(
      'aria-selected',
      'false'
    );

    expect(pedidos[0]?.searchParams.get('estadoHabilitacion')).toBe('pendiente');
    expect(pedidos[0]?.searchParams.get('limite')).toBe('20');
    expect(pedidos[0]?.searchParams.has('estadoOperativo')).toBe(false);

    expect(screen.getByText('Mostrando 1 de 1 conductores')).toBeInTheDocument();
    expect(screen.getByText('ana@taxii.test')).toBeInTheDocument();
    expect(screen.getByText('+54 11 5555-1234')).toBeInTheDocument();
    expect(screen.getByText('2 vehículos · 1 pendiente')).toBeInTheDocument();
    expect(screen.getByText('Vigente')).toBeInTheDocument();
    // La pestaña de Cuentas queda montada (oculta) y su filtro también dice «Cuenta activa».
    const listaConductores = screen.getByRole('list', { name: 'Conductores en revisión' });
    expect(within(listaConductores).getByText('Cuenta activa')).toBeInTheDocument();
  });

  it('consulta la cola de vehículos pendientes al cambiar de pestaña', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));
    const pedidosVehiculos = instalarVehiculos(() => ({
      cuerpo: { vehiculos: [crearVehiculo()], siguienteCursor: null, total: 1 }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No hay conductores pendientes')).toBeInTheDocument();
    expect(pedidosVehiculos).toHaveLength(0);

    await usuario.click(screen.getByRole('tab', { name: 'Vehículos' }));

    expect(await screen.findByRole('heading', { name: 'AB123CD' })).toBeInTheDocument();
    await waitFor(() => expect(pedidosVehiculos).toHaveLength(1));
    expect(pedidosVehiculos[0]?.searchParams.get('estadoHabilitacion')).toBe('pendiente');
    expect(pedidosVehiculos[0]?.searchParams.has('conductorUsuarioId')).toBe(false);
    expect(screen.getByText('Mostrando 1 de 1 vehículos')).toBeInTheDocument();
    expect(screen.getByText('Toyota Corolla · 2022')).toBeInTheDocument();
    expect(screen.getByText('Auto · 4 plazas')).toBeInTheDocument();
    expect(screen.getByText('Ana Chofer')).toBeInTheDocument();
    expect(screen.getByText('Licencia: Vigente')).toBeInTheDocument();
    expect(screen.getByText('Seguro: Vigente')).toBeInTheDocument();
    expect(screen.getByText('Cédula: Vencida')).toBeInTheDocument();
    expect(screen.getByText('Documentación: Vencida')).toBeInTheDocument();
  });

  it('valida el UUID del conductor y no consulta con un valor inválido', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));
    const pedidos = instalarVehiculos(() => ({
      cuerpo: { vehiculos: [], siguienteCursor: null, total: 0 }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('tab', { name: 'Vehículos' }));
    expect(await screen.findByText('No hay vehículos pendientes')).toBeInTheDocument();
    const iniciales = pedidos.length;

    const campo = screen.getByLabelText('Usuario conductor (UUID, opcional)');
    await usuario.type(campo, 'no-es-un-uuid');

    expect(await screen.findByText(/Ingresá un UUID válido/)).toBeInTheDocument();
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(pedidos).toHaveLength(iniciales);
    expect(pedidos.some((url) => url.toString().includes('no-es-un-uuid'))).toBe(false);

    await usuario.clear(campo);
    await usuario.type(campo, CONDUCTOR_ID_VEHICULO);
    await waitFor(() =>
      expect(pedidos.at(-1)?.searchParams.get('conductorUsuarioId')).toBe(CONDUCTOR_ID_VEHICULO)
    );
  });

  it('vuelve a consultar al cambiar los filtros de conductores', async () => {
    const pedidos = instalarConductores((url) => {
      if (url.searchParams.get('estadoHabilitacion') === 'habilitado') {
        return {
          cuerpo: {
            conductores: [
              crearConductor({ nombre: 'Beto Habilitado', estadoHabilitacion: 'habilitado' })
            ],
            siguienteCursor: null,
            total: 1
          }
        };
      }
      return { cuerpo: { conductores: [], siguienteCursor: null, total: 0 } };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No hay conductores pendientes')).toBeInTheDocument();

    await usuario.selectOptions(
      screen.getByLabelText('Estado de habilitación del conductor'),
      'habilitado'
    );

    expect(await screen.findByRole('heading', { name: 'Beto Habilitado' })).toBeInTheDocument();
    expect(pedidos.at(-1)?.searchParams.get('estadoHabilitacion')).toBe('habilitado');

    await usuario.selectOptions(
      screen.getByLabelText('Estado operativo del conductor'),
      'disponible'
    );

    await waitFor(() =>
      expect(pedidos.at(-1)?.searchParams.get('estadoOperativo')).toBe('disponible')
    );
  });

  it('vuelve a consultar al cambiar el filtro de habilitación de vehículos', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));
    const pedidos = instalarVehiculos((url) => {
      if (url.searchParams.get('estadoHabilitacion') === 'habilitado') {
        return {
          cuerpo: {
            vehiculos: [crearVehiculo({ patente: 'ZZ999ZZ', estadoHabilitacion: 'habilitado' })],
            siguienteCursor: null,
            total: 1
          }
        };
      }
      return { cuerpo: { vehiculos: [], siguienteCursor: null, total: 0 } };
    });

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('tab', { name: 'Vehículos' }));
    expect(await screen.findByText('No hay vehículos pendientes')).toBeInTheDocument();

    await usuario.selectOptions(
      screen.getByLabelText('Estado de habilitación del vehículo'),
      'habilitado'
    );

    expect(await screen.findByRole('heading', { name: 'ZZ999ZZ' })).toBeInTheDocument();
    expect(pedidos.at(-1)?.searchParams.get('estadoHabilitacion')).toBe('habilitado');
  });

  it('carga la página siguiente con el cursor sin duplicar tarjetas', async () => {
    const ana = crearConductor({ nombre: 'Ana Primera Página' });
    const beto = crearConductor({ usuarioId: CONDUCTOR_ID_2, nombre: 'Beto Segunda Página' });

    const pedidos = instalarConductores((url) => {
      if (url.searchParams.get('cursor') === '20') {
        return { cuerpo: { conductores: [ana, beto], siguienteCursor: null, total: 2 } };
      }
      return { cuerpo: { conductores: [ana], siguienteCursor: '20', total: 2 } };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Ana Primera Página' })).toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 de 2 conductores')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Beto Segunda Página' })).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByRole('heading', { name: 'Beto Segunda Página' })).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '20')).toBe(true);
    expect(screen.getByText('Mostrando 2 de 2 conductores')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Ana Primera Página' })).toHaveLength(1);
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(2);
  });

  it('muestra el estado vacío de la cola de conductores', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));

    renderPagina();

    expect(await screen.findByText('No hay conductores pendientes')).toBeInTheDocument();
    expect(
      screen.getByText(/No queda ningún perfil esperando la revisión administrativa/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('muestra el error del backend y reintenta la consulta', async () => {
    let intentos = 0;
    instalarConductores(() => {
      intentos += 1;
      if (intentos === 1) {
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'La cola de conductores no está disponible.',
              requestId: 'req-admin-500'
            }
          }
        };
      }
      return {
        cuerpo: { conductores: [crearConductor()], siguienteCursor: null, total: 1 }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('No pudimos cargar los conductores')).toBeInTheDocument();
    expect(screen.getByText('La cola de conductores no está disponible.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-admin-500')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('heading', { name: 'Ana Chofer' })).toBeInTheDocument();
    expect(screen.queryByText('No pudimos cargar los conductores')).not.toBeInTheDocument();
    expect(intentos).toBe(2);
  });

  it('registra la habilitación de un conductor con Idempotency-Key y refresca la cola', async () => {
    const conductor = crearConductor();
    const pedidos = instalarConductores(() => ({
      cuerpo: { conductores: [conductor], siguienteCursor: null, total: 1 }
    }));

    const claves: (string | null)[] = [];
    const cuerpos: unknown[] = [];
    servidor.use(
      http.patch('*/api/conductores/:usuarioId/habilitacion', async ({ request, params }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        cuerpos.push(await request.json());
        expect(String(params.usuarioId)).toBe(CONDUCTOR_ID);
        return HttpResponse.json({ perfil: perfilDe(conductor) });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByRole('heading', { name: 'Ana Chofer' })).toBeInTheDocument();
    const formulario = await abrirRevisionConductor(usuario);

    expect(within(formulario).getByLabelText('Nuevo estado')).toHaveValue('habilitado');
    expect(screen.getByText('Estado actual:')).toBeInTheDocument();
    expect(screen.getByText('Motivo actual: sin motivo registrado')).toBeInTheDocument();

    await completarYEnviar(usuario, formulario, 'Documentación revisada');

    expect(await screen.findByText('Habilitación registrada: «Habilitado».')).toBeInTheDocument();
    expect(cuerpos).toEqual([{ estado: 'habilitado', motivo: 'Documentación revisada' }]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    await waitFor(() => expect(pedidos.length).toBeGreaterThanOrEqual(2));
    expect(
      screen.queryByRole('form', { name: 'Revisar habilitación del conductor' })
    ).not.toBeInTheDocument();
  });

  it('conserva la Idempotency-Key tras un envío fallido y la renueva al confirmar', async () => {
    const conductor = crearConductor();
    instalarConductores(() => ({
      cuerpo: { conductores: [conductor], siguienteCursor: null, total: 1 }
    }));

    const claves: (string | null)[] = [];
    let intentos = 0;
    servidor.use(
      http.patch('*/api/conductores/:usuarioId/habilitacion', ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        intentos += 1;
        if (intentos === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No se pudo registrar la decisión.',
                requestId: 'req-reintento'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ perfil: perfilDe(conductor) });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    const formulario = await abrirRevisionConductor(usuario);
    await completarYEnviar(usuario, formulario, 'Documentación revisada');

    expect(await screen.findByText('No se pudo registrar la decisión.')).toBeInTheDocument();
    expect(claves).toHaveLength(1);

    await usuario.click(within(formulario).getByRole('button', { name: 'Guardar decisión' }));

    expect(await screen.findByText('Habilitación registrada: «Habilitado».')).toBeInTheDocument();
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);

    const formularioNuevo = await abrirRevisionConductor(usuario);
    await completarYEnviar(usuario, formularioNuevo, 'Segunda revisión');

    await waitFor(() => expect(claves).toHaveLength(3));
    expect(claves[2]).not.toBe(claves[0]);
  });

  it('bloquea el envío cuando el motivo es demasiado corto', async () => {
    const conductor = crearConductor();
    instalarConductores(() => ({
      cuerpo: { conductores: [conductor], siguienteCursor: null, total: 1 }
    }));

    let pedidosPatch = 0;
    servidor.use(
      http.patch('*/api/conductores/:usuarioId/habilitacion', () => {
        pedidosPatch += 1;
        return HttpResponse.json({ perfil: perfilDe(conductor) });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    const formulario = await abrirRevisionConductor(usuario);
    await completarYEnviar(usuario, formulario, 'ok');

    expect(
      await screen.findByText('El motivo debe tener al menos 5 caracteres.')
    ).toBeInTheDocument();
    expect(pedidosPatch).toBe(0);
    expect(
      screen.getByRole('form', { name: 'Revisar habilitación del conductor' })
    ).toBeInTheDocument();
  });

  it('muestra el 409 LICENCIA_NO_VIGENTE del backend', async () => {
    const conductor = crearConductor({ licenciaVigente: false });
    instalarConductores(() => ({
      cuerpo: { conductores: [conductor], siguienteCursor: null, total: 1 }
    }));

    servidor.use(
      http.patch('*/api/conductores/:usuarioId/habilitacion', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'LICENCIA_NO_VIGENTE',
              mensaje: 'El conductor no tiene una licencia vigente.',
              requestId: 'req-licencia'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderPagina();

    expect(await screen.findByText('Sin licencia vigente')).toBeInTheDocument();
    const formulario = await abrirRevisionConductor(usuario);
    await completarYEnviar(usuario, formulario, 'Documentación revisada');

    expect(
      await screen.findByText('El conductor no tiene una licencia vigente.')
    ).toBeInTheDocument();
    expect(screen.getByText('No se puede habilitar todavía')).toBeInTheDocument();
    expect(screen.getByText('LICENCIA_NO_VIGENTE')).toBeInTheDocument();
    expect(
      screen.getByRole('form', { name: 'Revisar habilitación del conductor' })
    ).toBeInTheDocument();
  });

  it('muestra el 409 DOCUMENTACION_NO_VIGENTE al habilitar un vehículo', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));
    instalarVehiculos(() => ({
      cuerpo: { vehiculos: [crearVehiculo()], siguienteCursor: null, total: 1 }
    }));

    servidor.use(
      http.patch('*/api/conductores/vehiculos/:vehiculoId/habilitacion', ({ params }) => {
        expect(String(params.vehiculoId)).toBe(VEHICULO_ID);
        return HttpResponse.json(
          {
            error: {
              codigo: 'DOCUMENTACION_NO_VIGENTE',
              mensaje: 'El vehículo no tiene la documentación vigente.',
              requestId: 'req-documentacion'
            }
          },
          { status: 409 }
        );
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('tab', { name: 'Vehículos' }));
    const formulario = await abrirRevisionVehiculo(usuario);
    await completarYEnviar(usuario, formulario, 'Documentación revisada');

    expect(
      await screen.findByText('El vehículo no tiene la documentación vigente.')
    ).toBeInTheDocument();
    expect(screen.getByText('DOCUMENTACION_NO_VIGENTE')).toBeInTheDocument();
    expect(
      screen.getByRole('form', { name: 'Revisar habilitación del vehículo' })
    ).toBeInTheDocument();
  });

  it('registra la habilitación de un vehículo y refresca la cola', async () => {
    instalarConductores(() => ({ cuerpo: { conductores: [], siguienteCursor: null, total: 0 } }));
    const vehiculo = crearVehiculo();
    const pedidos = instalarVehiculos(() => ({
      cuerpo: { vehiculos: [vehiculo], siguienteCursor: null, total: 1 }
    }));

    let cuerpoRecibido: unknown = null;
    let claveRecibida: string | null = null;
    servidor.use(
      http.patch('*/api/conductores/vehiculos/:vehiculoId/habilitacion', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ vehiculo: vehiculoConductorDe(vehiculo) });
      })
    );

    const usuario = userEvent.setup();
    renderPagina();

    await usuario.click(screen.getByRole('tab', { name: 'Vehículos' }));
    const formulario = await abrirRevisionVehiculo(usuario);
    await completarYEnviar(usuario, formulario, 'Cédula cargada', 'habilitado');

    expect(await screen.findByText('Habilitación registrada: «Habilitado».')).toBeInTheDocument();
    expect(cuerpoRecibido).toEqual({ estado: 'habilitado', motivo: 'Cédula cargada' });
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    await waitFor(() => expect(pedidos.length).toBeGreaterThanOrEqual(2));
    expect(
      screen.queryByRole('form', { name: 'Revisar habilitación del vehículo' })
    ).not.toBeInTheDocument();
  });

  it('expone pestañas accesibles y permite iniciar la revisión con el teclado', async () => {
    instalarConductores(() => ({
      cuerpo: { conductores: [crearConductor()], siguienteCursor: null, total: 1 }
    }));
    instalarVehiculos(() => ({ cuerpo: { vehiculos: [], siguienteCursor: null, total: 0 } }));

    const usuario = userEvent.setup();
    renderPagina();

    const tabConductores = screen.getByRole('tab', { name: 'Conductores' });
    const tabVehiculos = screen.getByRole('tab', { name: 'Vehículos' });

    expect(
      screen.getByRole('tablist', { name: 'Secciones de administración' })
    ).toBeInTheDocument();
    expect(tabConductores).toHaveAttribute('aria-selected', 'true');
    expect(tabVehiculos).toHaveAttribute('aria-selected', 'false');
    expect(tabConductores).toHaveAttribute('aria-controls', 'panel-conductores');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-conductores');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'pestana-conductores');

    tabConductores.focus();
    await usuario.keyboard('{ArrowRight}');

    await waitFor(() => expect(tabVehiculos).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(document.activeElement).toBe(tabVehiculos));
    await waitFor(() =>
      expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-vehiculos')
    );

    await usuario.keyboard('{Home}');
    await waitFor(() => expect(tabConductores).toHaveAttribute('aria-selected', 'true'));

    const revisar = await screen.findByRole('button', {
      name: 'Revisar habilitación de Ana Chofer'
    });
    revisar.focus();
    expect(document.activeElement).toBe(revisar);

    await usuario.keyboard('{Enter}');

    const formulario = await screen.findByRole('form', {
      name: 'Revisar habilitación del conductor'
    });
    expect(formulario).toBeInTheDocument();
    const motivo = screen.getByLabelText('Motivo de la decisión');
    await waitFor(() => expect(document.activeElement).toBe(motivo));
  });
});
