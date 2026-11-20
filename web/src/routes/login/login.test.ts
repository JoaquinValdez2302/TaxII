import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rol } from '$lib/api/tipos.js';

const mocks = vi.hoisted(() => ({
  iniciarSesion: vi.fn()
}));

vi.mock('$lib/auth/sesion.svelte.js', () => ({
  sesion: {
    usuario: null,
    inicializada: true,
    estaAutenticado: false
  },
  iniciarSesion: mocks.iniciarSesion
}));

import { goto } from '$app/navigation';
import LoginPage from './+page.svelte';

function usuarioConRol(rol: Rol) {
  return {
    id: `usuario-${rol}`,
    email: `${rol}@ejemplo.com`,
    nombre: `Persona ${rol}`,
    rol,
    estado: 'activo',
    creadoEn: '2026-01-01T00:00:00.000Z'
  };
}

describe('página de inicio de sesión', () => {
  beforeEach(() => {
    vi.mocked(goto).mockReset();
    mocks.iniciarSesion.mockReset();
  });

  it('muestra un formulario accesible y oculta la contraseña', () => {
    render(LoginPage);

    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    const contrasena = screen.getByLabelText('Contraseña');
    expect(contrasena).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeEnabled();
  });

  it('valida los campos vacíos antes de llamar al backend', async () => {
    const usuario = userEvent.setup();
    render(LoginPage);

    await usuario.click(screen.getByRole('button', { name: /ingresar/i }));

    expect(await screen.findByText('Ingresá tu email.')).toBeInTheDocument();
    expect(await screen.findByText('Ingresá tu contraseña.')).toBeInTheDocument();
    expect(mocks.iniciarSesion).not.toHaveBeenCalled();
  });

  it.each([
    ['pasajero', '/pasajero'],
    ['chofer', '/chofer'],
    ['operador', '/operador'],
    ['administrador', '/admin']
  ] as const)('redirige al inicio propio del rol %s', async (rol, esperado) => {
    const usuario = userEvent.setup();
    mocks.iniciarSesion.mockResolvedValue(usuarioConRol(rol));
    render(LoginPage);

    await usuario.type(screen.getByLabelText('Email'), `${rol}@ejemplo.com`);
    await usuario.type(screen.getByLabelText('Contraseña'), 'Secreta123');
    await usuario.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => {
      expect(mocks.iniciarSesion).toHaveBeenCalledWith({
        email: `${rol}@ejemplo.com`,
        contrasena: 'Secreta123'
      });
    });
    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith(esperado, { replaceState: true });
    });
  });
});
