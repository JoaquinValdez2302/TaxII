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
import { establecerUrlDePrueba } from '../../test/mocks/app-state.js';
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
    establecerUrlDePrueba('/login');
    vi.mocked(goto).mockReset();
    mocks.iniciarSesion.mockReset();
  });

  it('muestra un formulario accesible y oculta la contraseña', () => {
    render(LoginPage);

    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    const contrasena = screen.getByLabelText('Contraseña');
    expect(contrasena).toHaveAttribute('type', 'password');
    const alternarVisibilidad = screen.getByRole('button', { name: 'Mostrar contraseña' });
    expect(alternarVisibilidad).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeEnabled();
    const enlaceRegistro = screen.getByRole('link', { name: 'Crear cuenta' });
    expect(enlaceRegistro).toHaveAttribute('href', '/registro');
  });

  it('muestra y descarta el aviso de cuenta creada', async () => {
    establecerUrlDePrueba('/login?registro=ok');
    const usuario = userEvent.setup();
    render(LoginPage);

    expect(screen.getByText('Tu cuenta fue creada. Ya podés iniciar sesión.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Cerrar aviso' }));

    expect(
      screen.queryByText('Tu cuenta fue creada. Ya podés iniciar sesión.')
    ).not.toBeInTheDocument();
  });

  it('alterna la visibilidad de la contraseña sin perder el valor', async () => {
    const usuario = userEvent.setup();
    render(LoginPage);

    const contrasena = screen.getByLabelText('Contraseña');
    await usuario.type(contrasena, 'Secreta123');

    const botonMostrar = screen.getByRole('button', { name: 'Mostrar contraseña' });
    expect(contrasena).toHaveAttribute('type', 'password');
    expect(botonMostrar).toHaveAttribute('aria-pressed', 'false');
    expect(botonMostrar).toHaveAttribute('aria-controls', 'contrasena');
    expect(botonMostrar).toHaveAttribute('title', 'Mostrar contraseña');

    await usuario.click(botonMostrar);

    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('Secreta123');
    const botonOcultar = screen.getByRole('button', { name: 'Ocultar contraseña' });
    expect(botonOcultar).toHaveAttribute('aria-pressed', 'true');
    expect(botonOcultar).toHaveAttribute('title', 'Ocultar contraseña');

    await usuario.click(botonOcultar);

    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('Secreta123');
    expect(screen.getByRole('button', { name: 'Mostrar contraseña' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('el botón de visibilidad no envía el formulario', async () => {
    const usuario = userEvent.setup();
    render(LoginPage);

    const email = screen.getByLabelText('Email');
    await usuario.type(email, 'pasajero@ejemplo.com');
    await usuario.type(screen.getByLabelText('Contraseña'), 'Secreta123');

    const formulario = screen.getByLabelText('Contraseña').closest('form');
    expect(formulario).not.toBeNull();
    const alEnviar = vi.fn();
    formulario?.addEventListener('submit', alEnviar);

    await usuario.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));

    expect(alEnviar).not.toHaveBeenCalled();
    expect(mocks.iniciarSesion).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
    expect(email).toHaveValue('pasajero@ejemplo.com');
  });

  it('deshabilita el botón de visibilidad mientras se envía el formulario', async () => {
    const usuario = userEvent.setup();
    mocks.iniciarSesion.mockReturnValue(new Promise(() => undefined));
    render(LoginPage);

    await usuario.type(screen.getByLabelText('Email'), 'pasajero@ejemplo.com');
    await usuario.type(screen.getByLabelText('Contraseña'), 'Secreta123');
    await usuario.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Mostrar contraseña' })).toBeDisabled();
    });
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
