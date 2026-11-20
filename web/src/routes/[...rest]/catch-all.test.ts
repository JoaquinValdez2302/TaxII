import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { reiniciarSesionParaPruebas } from '$lib/auth/sesion.svelte.js';
import { establecerUrlDePrueba } from '../../test/mocks/app-state.js';
import CatchAllPage from './+page.svelte';

describe('ruta catch-all 404', () => {
  beforeEach(() => {
    reiniciarSesionParaPruebas();
    establecerUrlDePrueba('/ruta-que-no-existe');
  });

  it('muestra la página de no encontrado', () => {
    render(CatchAllPage);

    expect(screen.getByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
    expect(screen.getByText('/ruta-que-no-existe')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a iniciar sesión' })).toHaveAttribute(
      'href',
      '/login'
    );
  });
});
