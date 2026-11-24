import { within } from '@testing-library/dom';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import type { Usuario } from '$lib/api/tipos.js';
import { servidor } from '../../test/servidor.js';
import RegistroPage from './+page.svelte';

const USUARIO: Usuario = {
  id: '00000000-0000-4000-8000-000000000010',
  email: 'ana@ejemplo.com',
  nombre: 'Ana Pérez',
  rol: 'chofer',
  estado: 'activo',
  creadoEn: '2026-01-01T00:00:00.000Z'
};

async function completarFormulario(usuario: ReturnType<typeof userEvent.setup>): Promise<void> {
  await usuario.type(screen.getByLabelText('Nombre'), 'Ana Pérez');
  await usuario.type(screen.getByLabelText('Email'), 'ana@ejemplo.com');
  await usuario.type(screen.getByLabelText('Contraseña'), 'Secreta123');
}

describe('página de registro público', () => {
  beforeEach(() => {
    vi.mocked(goto).mockReset();
  });

  it('muestra el formulario y sólo los roles de autorregistro', () => {
    render(RegistroPage);

    expect(screen.getByRole('heading', { name: 'Crear cuenta' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'password');

    const rol = screen.getByRole('combobox', { name: 'Rol' });
    expect(rol).toHaveValue('pasajero');
    const opciones = within(rol).getAllByRole('option') as HTMLOptionElement[];
    expect(opciones.map((opcion) => opcion.value)).toEqual(['pasajero', 'chofer']);
    expect(opciones.map((opcion) => opcion.textContent?.trim())).toEqual(['Pasajero', 'Chofer']);

    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login');
  });

  it('valida los campos vacíos antes de llamar al backend', async () => {
    const usuario = userEvent.setup();
    render(RegistroPage);

    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(
      await screen.findByText('El nombre debe tener al menos 2 caracteres.')
    ).toBeInTheDocument();
    expect(await screen.findByText('Ingresá tu email.')).toBeInTheDocument();
    expect(
      await screen.findByText('La contraseña debe tener al menos 8 caracteres.')
    ).toBeInTheDocument();
    expect(goto).not.toHaveBeenCalled();
  });

  it('exige número, mayúscula y minúscula en la contraseña', async () => {
    const usuario = userEvent.setup();
    render(RegistroPage);

    await completarFormulario(usuario);
    await usuario.clear(screen.getByLabelText('Contraseña'));
    await usuario.type(screen.getByLabelText('Contraseña'), 'Secretpass');
    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(
      await screen.findByText('La contraseña debe incluir al menos un número.')
    ).toBeInTheDocument();
    expect(goto).not.toHaveBeenCalled();
  });

  it('crea la cuenta, envía idempotencia y vuelve al login', async () => {
    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    servidor.use(
      http.post('*/api/auth/registro', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ usuario: USUARIO }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    render(RegistroPage);

    await completarFormulario(usuario);
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Rol' }), 'chofer');
    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/login?registro=ok', { replaceState: true });
    });
    expect(cuerpoRecibido).toEqual({
      nombre: 'Ana Pérez',
      email: 'ana@ejemplo.com',
      contrasena: 'Secreta123',
      rol: 'chofer'
    });
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('muestra el email duplicado como error del campo email', async () => {
    servidor.use(
      http.post('*/api/auth/registro', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'EMAIL_YA_REGISTRADO',
              mensaje: 'Ya existe una cuenta con ese email.',
              requestId: 'req-duplicado'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    render(RegistroPage);

    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText('Ya existe una cuenta con ese email.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(goto).not.toHaveBeenCalled();
  });

  it('reutiliza la clave de idempotencia después de un envío fallido', async () => {
    const claves: (string | null)[] = [];
    let intentos = 0;
    servidor.use(
      http.post('*/api/auth/registro', async ({ request }) => {
        claves.push(request.headers.get('Idempotency-Key'));
        intentos += 1;
        if (intentos === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'ERROR_DEL_SERVIDOR',
                mensaje: 'No pudimos crear la cuenta.',
                requestId: 'req-500'
              }
            },
            { status: 500 }
          );
        }
        return HttpResponse.json({ usuario: USUARIO }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    render(RegistroPage);

    await completarFormulario(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText('No pudimos crear la cuenta.')).toBeInTheDocument();
    expect(screen.getByText('Referencia: req-500')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => {
      expect(goto).toHaveBeenCalledWith('/login?registro=ok', { replaceState: true });
    });
    expect(claves).toHaveLength(2);
    expect(claves[0]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(claves[0]).toBe(claves[1]);
  });

  it('el botón de visibilidad no envía el formulario', async () => {
    const usuario = userEvent.setup();
    render(RegistroPage);

    await completarFormulario(usuario);

    const formulario = screen.getByLabelText('Contraseña').closest('form');
    expect(formulario).not.toBeNull();
    const alEnviar = vi.fn();
    formulario?.addEventListener('submit', alEnviar);

    await usuario.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));

    expect(alEnviar).not.toHaveBeenCalled();
    expect(goto).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('Secreta123');
  });
});
