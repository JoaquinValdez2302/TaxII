import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

  it('envía las credenciales y redirige al inicio', async () => {
    const usuario = userEvent.setup();
    mocks.iniciarSesion.mockResolvedValue({ id: 'uuid', nombre: 'Pasajero' });
    render(LoginPage);

    await usuario.type(screen.getByLabelText('Email'), 'pasajero@ejemplo.com');
    await usuario.type(screen.getByLabelText('Contraseña'), 'Secreta123');
    await usuario.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => {
      expect(mocks.iniciarSesion).toHaveBeenCalledWith({
        email: 'pasajero@ejemplo.com',
        contrasena: 'Secreta123'
      });
    });
    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/', { replaceState: true });
    });
  });
});
