import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Usuario } from '$lib/api/tipos.js';
import type { EstadoCuentaUsuario, UsuarioAdministracion } from '$lib/features/admin/tipos.js';
import AdminPageHarness from './AdminPageHarness.svelte';
import { servidor } from './servidor.js';

const estadoSesion = vi.hoisted(() => ({
  usuario: null as Usuario | null
}));

vi.mock('$lib/auth/sesion.svelte.js', () => ({
  sesion: {
    get usuario() {
      return estadoSesion.usuario;
    },
    get inicializada() {
      return true;
    },
    get estaAutenticado() {
      return estadoSesion.usuario !== null;
    }
  },
  actualizarUsuario: (usuario: Usuario) => {
    estadoSesion.usuario = usuario;
  },
  limpiarSesion: () => {
    estadoSesion.usuario = null;
  },
  cerrarSesion: async () => {}
}));

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USUARIO_ID = '11111111-1111-4111-8111-111111111111';
const USUARIO_ID_2 = '22222222-2222-4222-8222-222222222222';
const NUEVO_ID = '33333333-3333-4333-8333-333333333333';

const ADMIN_ACTUAL: Usuario = {
  id: ADMIN_ID,
  email: 'admin@taxii.test',
  nombre: 'Admin Actual',
  rol: 'administrador',
  estado: 'activo',
  creadoEn: '2026-01-01T09:00:00.000Z'
};

function crearUsuario(overrides: Partial<UsuarioAdministracion> = {}): UsuarioAdministracion {
  return {
    id: USUARIO_ID,
    email: 'ana.pasajera@taxii.test',
    nombre: 'Ana Pasajera',
    rol: 'pasajero',
    estado: 'activo',
    creadoEn: '2026-01-01T10:00:00.000Z',
    actualizadoEn: '2026-01-01T10:00:00.000Z',
    ...overrides
  };
}

interface RespuestaMsw {
  cuerpo: Record<string, unknown>;
  estado?: number;
}

function instalarUsuarios(responder: (url: URL) => RespuestaMsw): URL[] {
  const pedidos: URL[] = [];
  servidor.use(
    http.get('*/api/admin/usuarios', ({ request }) => {
      const url = new URL(request.url);
      pedidos.push(url);
      const { cuerpo, estado = 200 } = responder(url);
      return HttpResponse.json(cuerpo, { status: estado });
    })
  );
  return pedidos;
}

function instalarCambioEstado(
  responder: (datos: { usuarioId: string; cuerpo: Record<string, unknown> }) => RespuestaMsw
): Record<string, unknown>[] {
  const cuerpos: Record<string, unknown>[] = [];
  servidor.use(
    http.patch('*/api/auth/usuarios/:usuarioId/estado', async ({ request, params }) => {
      const cuerpo = (await request.json()) as Record<string, unknown>;
      cuerpos.push(cuerpo);
      const { cuerpo: respuesta, estado = 200 } = responder({
        usuarioId: String(params.usuarioId),
        cuerpo
      });
      return HttpResponse.json(respuesta, { status: estado });
    })
  );
  return cuerpos;
}

function instalarAlta(
  responder: (datos: { cuerpo: Record<string, unknown>; clave: string | null }) => RespuestaMsw
): { cuerpos: Record<string, unknown>[]; claves: (string | null)[] } {
  const cuerpos: Record<string, unknown>[] = [];
  const claves: (string | null)[] = [];
  servidor.use(
    http.post('*/api/admin/usuarios', async ({ request }) => {
      const cuerpo = (await request.json()) as Record<string, unknown>;
      cuerpos.push(cuerpo);
      claves.push(request.headers.get('Idempotency-Key'));
      const { cuerpo: respuesta, estado = 201 } = responder({
        cuerpo,
        clave: request.headers.get('Idempotency-Key')
      });
      return HttpResponse.json(respuesta, { status: estado });
    })
  );
  return { cuerpos, claves };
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

async function abrirCuentas(usuario: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await usuario.click(screen.getByRole('tab', { name: 'Cuentas' }));
  return screen.findByRole('tabpanel', { name: 'Cuentas' });
}

async function abrirAlta(usuario: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await usuario.click(await screen.findByRole('button', { name: 'Nueva cuenta' }));
  return screen.findByRole('form', { name: 'Nueva cuenta' });
}

async function completarAlta(
  usuario: ReturnType<typeof userEvent.setup>,
  formulario: HTMLElement,
  datos: { nombre: string; email: string; contrasena: string; rol: string }
): Promise<void> {
  await usuario.type(within(formulario).getByLabelText('Nombre'), datos.nombre);
  await usuario.type(within(formulario).getByLabelText('Email'), datos.email);
  await usuario.type(within(formulario).getByLabelText('Contraseña'), datos.contrasena);
  await usuario.selectOptions(within(formulario).getByLabelText('Rol'), datos.rol);
}

async function confirmarAccion(
  usuario: ReturnType<typeof userEvent.setup>,
  etiqueta: string,
  confirmacion: string
): Promise<void> {
  await usuario.click(screen.getByRole('button', { name: etiqueta }));
  const grupo = await screen.findByRole('group', { name: /confirmación/i });
  await usuario.click(within(grupo).getByRole('button', { name: confirmacion }));
}

describe('pestaña de cuentas del panel de administración', () => {
  beforeEach(() => {
    estadoSesion.usuario = ADMIN_ACTUAL;
  });

  it('consulta cuentas sólo al abrir la pestaña y no expone campos privados', async () => {
    const pedidos = instalarUsuarios(() => ({
      cuerpo: {
        usuarios: [
          {
            ...crearUsuario(),
            hashContrasena: 'hash-secreto',
            tokens: { acceso: 'token-secreto', refresco: 'refresco-secreto' },
            sesiones: [{ id: 'sesion-secreta' }]
          },
          crearUsuario({
            id: USUARIO_ID_2,
            email: 'beto.chofer@taxii.test',
            nombre: 'Beto Chofer',
            rol: 'chofer'
          })
        ],
        siguienteCursor: null,
        total: 2
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();

    expect(pedidos).toHaveLength(0);
    const panel = await abrirCuentas(usuario);
    expect(await within(panel).findByRole('heading', { name: 'Ana Pasajera' })).toBeInTheDocument();

    await waitFor(() => expect(pedidos).toHaveLength(1));
    expect(pedidos[0]?.searchParams.get('limite')).toBe('20');
    expect(pedidos[0]?.searchParams.has('rol')).toBe(false);
    expect(pedidos[0]?.searchParams.has('estado')).toBe(false);
    expect(pedidos[0]?.searchParams.has('buscar')).toBe(false);

    expect(screen.getByText('Mostrando 2 de 2 cuentas')).toBeInTheDocument();
    const lista = within(panel).getByRole('list', { name: 'Cuentas de usuario' });
    expect(within(lista).getByText('ana.pasajera@taxii.test')).toBeInTheDocument();
    expect(within(lista).getByText('Beto Chofer')).toBeInTheDocument();
    // El rol se repite en cada tarjeta: la etiqueta del encabezado y «Rol asignado».
    const tarjetaAna = within(lista).getByRole('article', { name: 'Ana Pasajera' });
    const tarjetaBeto = within(lista).getByRole('article', { name: 'Beto Chofer' });
    expect(within(tarjetaAna).getAllByText('Pasajero')).toHaveLength(2);
    expect(within(tarjetaBeto).getAllByText('Chofer')).toHaveLength(2);
    expect(within(lista).getAllByText('Cuenta activa')).toHaveLength(2);

    const fecha = lista.querySelector('time');
    expect(fecha).toHaveAttribute('datetime', '2026-01-01T10:00:00.000Z');
    expect(fecha?.textContent).not.toBe('2026-01-01T10:00:00.000Z');

    expect(document.body.textContent).not.toContain('hash-secreto');
    expect(document.body.textContent).not.toContain('token-secreto');
    expect(document.body.textContent).not.toContain('refresco-secreto');
    expect(document.body.textContent).not.toContain('sesion-secreta');
  });

  it('envía rol, estado y búsqueda como parámetros y permite limpiar los filtros', async () => {
    const pedidos = instalarUsuarios(() => ({
      cuerpo: { usuarios: [], siguienteCursor: null, total: 0 }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);

    expect(await within(panel).findByText('No hay cuentas registradas')).toBeInTheDocument();
    const iniciales = pedidos.length;

    await usuario.selectOptions(screen.getByLabelText('Rol'), 'operador');
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('rol')).toBe('operador'));

    await usuario.selectOptions(screen.getByLabelText('Estado de la cuenta'), 'bloqueado');
    await waitFor(() => {
      expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('bloqueado');
      expect(pedidos.at(-1)?.searchParams.get('rol')).toBe('operador');
    });

    const busqueda = screen.getByLabelText('Buscar por nombre o email');
    await usuario.type(busqueda, '  ana  ');
    // La consulta no se repite en cada tecla: el texto recién se aplica al buscar.
    expect(pedidos).toHaveLength(iniciales + 2);

    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get('buscar')).toBe('ana'));
    expect(pedidos.at(-1)?.searchParams.get('estado')).toBe('bloqueado');
    expect(pedidos.at(-1)?.searchParams.get('rol')).toBe('operador');

    await usuario.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await waitFor(() => {
      const ultimo = pedidos.at(-1);
      expect(ultimo?.searchParams.has('rol')).toBe(false);
      expect(ultimo?.searchParams.has('estado')).toBe(false);
      expect(ultimo?.searchParams.has('buscar')).toBe(false);
    });
    expect(screen.getByLabelText('Rol')).toHaveValue('todos');
    expect(screen.getByLabelText('Estado de la cuenta')).toHaveValue('todos');
    expect(busqueda).toHaveValue('');
  });

  it('deshabilita el bloqueo de la propia cuenta y lo avisa', async () => {
    instalarUsuarios(() => ({
      cuerpo: {
        usuarios: [
          crearUsuario({
            id: ADMIN_ID,
            email: ADMIN_ACTUAL.email,
            nombre: 'Admin Actual',
            rol: 'administrador'
          }),
          crearUsuario()
        ],
        siguienteCursor: null,
        total: 2
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);

    const propio = await within(panel).findByRole('button', {
      name: 'Bloquear la cuenta de Admin Actual'
    });
    expect(propio).toBeDisabled();
    expect(within(panel).getByText('No podés bloquear tu propia cuenta.')).toBeInTheDocument();

    expect(
      within(panel).getByRole('button', { name: 'Bloquear la cuenta de Ana Pasajera' })
    ).toBeEnabled();
  });

  it('bloquea y reactiva una cuenta con confirmación y muestra el éxito', async () => {
    let estadoAna: EstadoCuentaUsuario = 'activo';
    const pedidos = instalarUsuarios(() => ({
      cuerpo: {
        usuarios: [crearUsuario({ estado: estadoAna })],
        siguienteCursor: null,
        total: 1
      }
    }));
    const cuerpos = instalarCambioEstado(({ usuarioId, cuerpo }) => {
      expect(usuarioId).toBe(USUARIO_ID);
      estadoAna = cuerpo.estado as EstadoCuentaUsuario;
      return {
        cuerpo: {
          usuario: {
            id: USUARIO_ID,
            email: 'ana.pasajera@taxii.test',
            nombre: 'Ana Pasajera',
            rol: 'pasajero',
            estado: estadoAna,
            creadoEn: '2026-01-01T10:00:00.000Z'
          }
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);
    await within(panel).findByRole('heading', { name: 'Ana Pasajera' });
    const lista = within(panel).getByRole('list', { name: 'Cuentas de usuario' });

    await confirmarAccion(usuario, 'Bloquear la cuenta de Ana Pasajera', 'Confirmar bloqueo');

    expect(await screen.findByText('Cuenta de Ana Pasajera bloqueada.')).toBeInTheDocument();
    expect(cuerpos).toEqual([{ estado: 'bloqueado' }]);
    expect(await within(lista).findByText('Cuenta bloqueada')).toBeInTheDocument();
    await waitFor(() => expect(pedidos.length).toBeGreaterThanOrEqual(2));

    await confirmarAccion(usuario, 'Reactivar la cuenta de Ana Pasajera', 'Confirmar reactivación');

    expect(await screen.findByText('Cuenta de Ana Pasajera reactivada.')).toBeInTheDocument();
    expect(cuerpos).toEqual([{ estado: 'bloqueado' }, { estado: 'activo' }]);
    expect(await within(lista).findByText('Cuenta activa')).toBeInTheDocument();
  });

  it('muestra el 409 cuando el servidor rechaza el bloqueo', async () => {
    instalarUsuarios(() => ({
      cuerpo: {
        usuarios: [crearUsuario()],
        siguienteCursor: null,
        total: 1
      }
    }));
    instalarCambioEstado(() => ({
      estado: 409,
      cuerpo: {
        error: {
          codigo: 'NO_PUEDE_BLOQUEARSE_A_SI_MISMO',
          mensaje: 'No podés bloquear tu propia cuenta.',
          requestId: 'req-auto-bloqueo'
        }
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);
    await within(panel).findByRole('heading', { name: 'Ana Pasajera' });
    const lista = within(panel).getByRole('list', { name: 'Cuentas de usuario' });

    await confirmarAccion(usuario, 'Bloquear la cuenta de Ana Pasajera', 'Confirmar bloqueo');

    expect(
      await within(panel).findByText('No podés bloquear tu propia cuenta.')
    ).toBeInTheDocument();
    expect(within(panel).getByText('NO_PUEDE_BLOQUEARSE_A_SI_MISMO')).toBeInTheDocument();
    expect(within(panel).getByText('Referencia: req-auto-bloqueo')).toBeInTheDocument();
    expect(within(lista).getByText('Cuenta activa')).toBeInTheDocument();
  });

  it('valida el alta, envía el cuerpo y la Idempotency-Key, y la clave se renueva al confirmar', async () => {
    const pedidos = instalarUsuarios(() => ({
      cuerpo: { usuarios: [], siguienteCursor: null, total: 0 }
    }));
    const alta = instalarAlta(() => ({
      cuerpo: {
        usuario: {
          id: NUEVO_ID,
          email: 'operador@taxii.test',
          nombre: 'Operador Nuevo',
          rol: 'operador',
          estado: 'activo',
          creadoEn: '2026-01-02T10:00:00.000Z'
        }
      }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    await abrirCuentas(usuario);
    const formulario = await abrirAlta(usuario);

    await usuario.click(within(formulario).getByRole('button', { name: 'Crear cuenta' }));

    expect(await within(formulario).findByText('Ingresá el email.')).toBeInTheDocument();
    expect(
      within(formulario).getByText('El nombre debe tener al menos 2 caracteres.')
    ).toBeInTheDocument();
    expect(
      within(formulario).getByText('La contraseña debe tener al menos 8 caracteres.')
    ).toBeInTheDocument();
    expect(alta.cuerpos).toHaveLength(0);

    const contrasena = within(formulario).getByLabelText('Contraseña');
    expect(contrasena).toHaveAttribute('type', 'password');
    await usuario.click(within(formulario).getByRole('button', { name: 'Mostrar contraseña' }));
    expect(contrasena).toHaveAttribute('type', 'text');
    await usuario.click(within(formulario).getByRole('button', { name: 'Ocultar contraseña' }));
    expect(contrasena).toHaveAttribute('type', 'password');

    await completarAlta(usuario, formulario, {
      nombre: 'Operador Nuevo',
      email: 'operador@taxii.test',
      contrasena: 'Operator123',
      rol: 'operador'
    });
    await usuario.click(within(formulario).getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText('Cuenta creada: operador@taxii.test.')).toBeInTheDocument();
    expect(alta.cuerpos).toEqual([
      {
        nombre: 'Operador Nuevo',
        email: 'operador@taxii.test',
        contrasena: 'Operator123',
        rol: 'operador'
      }
    ]);
    expect(alta.claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(screen.queryByRole('form', { name: 'Nueva cuenta' })).not.toBeInTheDocument();
    await waitFor(() => expect(pedidos.length).toBeGreaterThanOrEqual(2));

    const formularioNuevo = await abrirAlta(usuario);
    await completarAlta(usuario, formularioNuevo, {
      nombre: 'Otra Cuenta',
      email: 'otra@taxii.test',
      contrasena: 'OtraClave123',
      rol: 'chofer'
    });
    await usuario.click(within(formularioNuevo).getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => expect(alta.claves).toHaveLength(2));
    expect(alta.claves[1]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(alta.claves[1]).not.toBe(alta.claves[0]);
  });

  it('muestra EMAIL_YA_REGISTRADO y conserva la clave tras un envío fallido', async () => {
    instalarUsuarios(() => ({
      cuerpo: { usuarios: [], siguienteCursor: null, total: 0 }
    }));
    let intentos = 0;
    const alta = instalarAlta(({ cuerpo }) => {
      intentos += 1;
      if (intentos === 1) {
        return {
          estado: 409,
          cuerpo: {
            error: {
              codigo: 'EMAIL_YA_REGISTRADO',
              mensaje: 'Ya existe una cuenta con ese email.',
              requestId: 'req-email-duplicado'
            }
          }
        };
      }
      return {
        cuerpo: {
          usuario: {
            id: NUEVO_ID,
            email: cuerpo.email,
            nombre: cuerpo.nombre,
            rol: cuerpo.rol,
            estado: 'activo',
            creadoEn: '2026-01-02T10:00:00.000Z'
          }
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    await abrirCuentas(usuario);
    const formulario = await abrirAlta(usuario);
    await completarAlta(usuario, formulario, {
      nombre: 'Operador Nuevo',
      email: 'operador@taxii.test',
      contrasena: 'Operator123',
      rol: 'operador'
    });

    await usuario.click(within(formulario).getByRole('button', { name: 'Crear cuenta' }));

    expect(await within(formulario).findByText('Ese email ya está registrado')).toBeInTheDocument();
    // El mensaje aparece a propósito en el campo y en el aviso general del formulario.
    const errorEmail = formulario.querySelector('#error-alta-usuario-email');
    expect(errorEmail).toHaveTextContent('Ya existe una cuenta con ese email.');
    const alertaAlta = within(formulario).getByRole('alert');
    expect(alertaAlta).toHaveTextContent('Ya existe una cuenta con ese email.');
    expect(alertaAlta).toHaveTextContent('EMAIL_YA_REGISTRADO');
    expect(screen.getByRole('form', { name: 'Nueva cuenta' })).toBeInTheDocument();

    await usuario.click(within(formulario).getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText('Cuenta creada: operador@taxii.test.')).toBeInTheDocument();
    expect(alta.claves).toHaveLength(2);
    expect(alta.claves[1]).toBe(alta.claves[0]);
  });

  it('carga la página siguiente con el cursor sin duplicar cuentas', async () => {
    const ana = crearUsuario({ nombre: 'Ana Primera Página' });
    const beto = crearUsuario({
      id: USUARIO_ID_2,
      email: 'beto@taxii.test',
      nombre: 'Beto Segunda Página',
      rol: 'chofer'
    });

    const pedidos = instalarUsuarios((url) => {
      if (url.searchParams.get('cursor') === '20') {
        return { cuerpo: { usuarios: [ana, beto], siguienteCursor: null, total: 2 } };
      }
      return { cuerpo: { usuarios: [ana], siguienteCursor: '20', total: 2 } };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);

    expect(
      await within(panel).findByRole('heading', { name: 'Ana Primera Página' })
    ).toBeInTheDocument();
    expect(within(panel).getByText('Mostrando 1 de 2 cuentas')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('heading', { name: 'Beto Segunda Página' })
    ).not.toBeInTheDocument();

    await usuario.click(within(panel).getByRole('button', { name: 'Cargar más' }));

    expect(
      await within(panel).findByRole('heading', { name: 'Beto Segunda Página' })
    ).toBeInTheDocument();
    expect(pedidos.some((url) => url.searchParams.get('cursor') === '20')).toBe(true);
    expect(within(panel).getByText('Mostrando 2 de 2 cuentas')).toBeInTheDocument();
    expect(within(panel).getAllByRole('heading', { name: 'Ana Primera Página' })).toHaveLength(1);
    expect(
      within(within(panel).getByRole('list', { name: 'Cuentas de usuario' })).getAllByRole(
        'listitem'
      )
    ).toHaveLength(2);
  });

  it('muestra los estados vacíos general y filtrado', async () => {
    instalarUsuarios(() => ({
      cuerpo: { usuarios: [], siguienteCursor: null, total: 0 }
    }));

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);

    expect(await within(panel).findByText('No hay cuentas registradas')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();

    await usuario.selectOptions(screen.getByLabelText('Rol'), 'operador');

    expect(
      await within(panel).findByText('No hay cuentas que coincidan con los filtros')
    ).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await usuario.type(screen.getByLabelText('Buscar por nombre o email'), 'inexistente');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(
      await within(panel).findByText('No encontramos cuentas para «inexistente»')
    ).toBeInTheDocument();
  });

  it('muestra el error del backend y reintenta la consulta', async () => {
    let intentos = 0;
    instalarUsuarios(() => {
      intentos += 1;
      if (intentos === 1) {
        return {
          estado: 500,
          cuerpo: {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'El listado de cuentas no está disponible.',
              requestId: 'req-cuentas-500'
            }
          }
        };
      }
      return {
        cuerpo: {
          usuarios: [crearUsuario()],
          siguienteCursor: null,
          total: 1
        }
      };
    });

    const usuario = userEvent.setup();
    renderPagina();
    const panel = await abrirCuentas(usuario);

    expect(await within(panel).findByText('No pudimos cargar las cuentas')).toBeInTheDocument();
    expect(
      within(panel).getByText('El listado de cuentas no está disponible.')
    ).toBeInTheDocument();
    expect(within(panel).getByText('Referencia: req-cuentas-500')).toBeInTheDocument();

    await usuario.click(within(panel).getByRole('button', { name: 'Reintentar' }));

    expect(await within(panel).findByRole('heading', { name: 'Ana Pasajera' })).toBeInTheDocument();
    expect(within(panel).queryByText('No pudimos cargar las cuentas')).not.toBeInTheDocument();
    expect(intentos).toBe(2);
  });
});
