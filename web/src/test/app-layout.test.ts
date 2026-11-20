import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Usuario } from '$lib/api/tipos.js';
import { goto } from '$app/navigation';
import { establecerUrlDePrueba } from './mocks/app-state.js';
import { servidor } from './servidor.js';
import AppLayoutHarness from './AppLayoutHarness.svelte';

const estado = vi.hoisted(() => ({
  usuario: null as Usuario | null,
  inicializada: true,
  actualizarUsuario: vi.fn(),
  limpiarSesion: vi.fn(),
  cerrarSesion: vi.fn()
}));

vi.mock('$lib/auth/sesion.svelte.js', () => ({
  sesion: {
    get usuario() {
      return estado.usuario;
    },
    get inicializada() {
      return estado.inicializada;
    },
    get estaAutenticado() {
      return estado.usuario !== null;
    }
  },
  actualizarUsuario: (usuario: Usuario) => {
    estado.usuario = usuario;
    estado.actualizarUsuario(usuario);
  },
  limpiarSesion: () => {
    estado.usuario = null;
    estado.limpiarSesion();
  },
  cerrarSesion: estado.cerrarSesion
}));

const PASAJERO: Usuario = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'pasajero@ejemplo.com',
  nombre: 'Pasajero Original',
  rol: 'pasajero',
  estado: 'activo',
  creadoEn: '2026-01-01T00:00:00.000Z'
};

function nuevoCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderLayout(): void {
  render(AppLayoutHarness, { props: { cliente: nuevoCliente() } });
}

describe('guardia del área autenticada', () => {
  beforeEach(() => {
    estado.usuario = PASAJERO;
    estado.inicializada = true;
    estado.actualizarUsuario.mockReset();
    estado.limpiarSesion.mockReset();
    estado.cerrarSesion.mockReset();
    vi.mocked(goto).mockReset();
    establecerUrlDePrueba('/pasajero');
  });

  it('no muestra el contenido protegido hasta verificar la identidad', async () => {
    servidor.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json({ usuario: { ...PASAJERO, nombre: 'Pasajero Verificado' } })
      )
    );

    renderLayout();

    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
    expect(screen.getByText('Verificando identidad…')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Contenido protegido')).toBeInTheDocument();
    });
    expect(estado.actualizarUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ nombre: 'Pasajero Verificado' })
    );
    expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toBeInTheDocument();
  });

  it('redirige al login con el destino cuando no hay sesión', async () => {
    estado.usuario = null;

    renderLayout();

    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/login?redirigir=%2Fpasajero', { replaceState: true });
    });
    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
  });

  it('redirige al inicio propio cuando el rol no corresponde a la ruta', async () => {
    establecerUrlDePrueba('/admin');
    servidor.use(http.get('*/api/auth/me', () => HttpResponse.json({ usuario: PASAJERO })));

    renderLayout();

    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/pasajero', { replaceState: true });
    });
    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
  });

  it('ante un 401 limpia la sesión y redirige al login', async () => {
    servidor.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'NO_AUTENTICADO',
              mensaje: 'Tu sesión venció.',
              requestId: 'req-401'
            }
          },
          { status: 401 }
        )
      )
    );

    renderLayout();

    await waitFor(() => {
      expect(estado.limpiarSesion).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/login?redirigir=%2Fpasajero', { replaceState: true });
    });
    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
  });

  it('muestra un estado de error con reintento ante fallas no autenticadas', async () => {
    servidor.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'ERROR_DEL_SERVIDOR',
              mensaje: 'Falló el servidor.',
              requestId: 'req-500'
            }
          },
          { status: 500 }
        )
      )
    );

    renderLayout();

    expect(await screen.findByText('Falló el servidor.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
  });
});
