import { within } from '@testing-library/dom';
import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Rol, Usuario } from '$lib/api/tipos.js';
import { establecerUrlDePrueba } from './mocks/app-state.js';
import ShellHarness from './ShellHarness.svelte';

function usuarioConRol(rol: Rol): Usuario {
  return {
    id: `usuario-${rol}`,
    email: `${rol}@ejemplo.com`,
    nombre: `Persona ${rol}`,
    rol,
    estado: 'activo',
    creadoEn: '2026-01-01T00:00:00.000Z'
  };
}

describe('shell autenticado', () => {
  beforeEach(() => {
    establecerUrlDePrueba('/pasajero');
  });

  it('muestra la navegación del pasajero', () => {
    render(ShellHarness, { props: { usuario: usuarioConRol('pasajero') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Inicio')).toBeInTheDocument();
    expect(within(nav).getByText('Pedir viaje')).toBeInTheDocument();
    expect(within(nav).getByText('Historial')).toBeInTheDocument();
    expect(within(nav).getByText('Historial').closest('a')).toHaveAttribute(
      'href',
      '/pasajero/historial'
    );
    expect(within(nav).getByText('Pagos')).toBeInTheDocument();
    expect(within(nav).getByText('Pagos').closest('a')).toHaveAttribute('href', '/pasajero/pagos');
    expect(within(nav).getByText('Perfil')).toBeInTheDocument();
    expect(within(nav).getByText('Perfil').closest('a')).toHaveAttribute(
      'href',
      '/pasajero/perfil'
    );
    expect(within(nav).getByText('Viaje compartido')).toBeInTheDocument();
    expect(within(nav).getByText('Viaje compartido').closest('a')).toHaveAttribute(
      'href',
      '/pasajero/compartidos'
    );
    expect(within(nav).getByText('Viaje compartido').closest('a')).not.toHaveAttribute(
      'aria-current'
    );
    expect(within(nav).getByText('Inicio').closest('a')).toHaveAttribute('aria-current', 'page');
  });

  it('marca sólo Viaje compartido cuando el pasajero está en su página', () => {
    establecerUrlDePrueba('/pasajero/compartidos');
    render(ShellHarness, { props: { usuario: usuarioConRol('pasajero') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Viaje compartido').closest('a')).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('Pedir viaje').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('marca sólo la subruta activa cuando el pasajero está en su perfil', () => {
    establecerUrlDePrueba('/pasajero/perfil');
    render(ShellHarness, { props: { usuario: usuarioConRol('pasajero') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Perfil').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('muestra la navegación del chofer', () => {
    establecerUrlDePrueba('/chofer');
    render(ShellHarness, { props: { usuario: usuarioConRol('chofer') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Inicio')).toBeInTheDocument();
    expect(within(nav).getByText('Ofertas')).toBeInTheDocument();
    expect(within(nav).getByText('Viaje activo').closest('a')).toHaveAttribute(
      'href',
      '/chofer/viaje'
    );
    expect(within(nav).getByText('Viaje activo').closest('a')).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('Historial').closest('a')).toHaveAttribute(
      'href',
      '/chofer/historial'
    );
    expect(within(nav).getByText('Calificaciones').closest('a')).toHaveAttribute(
      'href',
      '/chofer/calificaciones'
    );
    expect(within(nav).getByText('Liquidaciones').closest('a')).toHaveAttribute(
      'href',
      '/chofer/liquidaciones'
    );
    expect(within(nav).getByText('Vehículos')).toBeInTheDocument();
  });

  it('marca Viaje activo cuando el chofer está en su página', () => {
    establecerUrlDePrueba('/chofer/viaje');
    render(ShellHarness, { props: { usuario: usuarioConRol('chofer') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const viajeActivo = within(nav).getByText('Viaje activo');
    expect(viajeActivo.closest('a')).toHaveAttribute('href', '/chofer/viaje');
    expect(viajeActivo.closest('a')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('Ofertas').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('mantiene activo Viaje activo en el detalle de un viaje', () => {
    establecerUrlDePrueba('/chofer/viaje/00000000-0000-4000-8000-000000000501');
    render(ShellHarness, { props: { usuario: usuarioConRol('chofer') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Viaje activo').closest('a')).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('marca sólo Calificaciones cuando el chofer está en su página', () => {
    establecerUrlDePrueba('/chofer/calificaciones');
    render(ShellHarness, { props: { usuario: usuarioConRol('chofer') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Calificaciones').closest('a')).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getByText('Historial').closest('a')).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('marca sólo Liquidaciones cuando el chofer está en su página', () => {
    establecerUrlDePrueba('/chofer/liquidaciones');
    render(ShellHarness, { props: { usuario: usuarioConRol('chofer') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Liquidaciones').closest('a')).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getByText('Inicio').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('muestra la navegación del operador', () => {
    establecerUrlDePrueba('/operador');
    render(ShellHarness, { props: { usuario: usuarioConRol('operador') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const viajes = within(nav).getByText('Viajes');
    expect(viajes.closest('a')).toHaveAttribute('href', '/operador');
    expect(viajes.closest('a')).toHaveAttribute('aria-current', 'page');
    const tarifas = within(nav).getByText('Tarifas');
    expect(tarifas.closest('a')).toHaveAttribute('href', '/operador/tarifas');
    expect(tarifas.closest('a')).not.toHaveAttribute('aria-current');
  });

  it('marca sólo Tarifas cuando el operador está en su página', () => {
    establecerUrlDePrueba('/operador/tarifas');
    render(ShellHarness, { props: { usuario: usuarioConRol('operador') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Tarifas').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText('Viajes').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('muestra la navegación del administrador', () => {
    establecerUrlDePrueba('/admin');
    render(ShellHarness, { props: { usuario: usuarioConRol('administrador') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const administracion = within(nav).getByText('Administración');
    expect(administracion.closest('a')).toHaveAttribute('href', '/admin');
    expect(administracion.closest('a')).toHaveAttribute('aria-current', 'page');
    const tarifas = within(nav).getByText('Tarifas');
    expect(tarifas.closest('a')).toHaveAttribute('href', '/admin/tarifas');
    expect(tarifas.closest('a')).not.toHaveAttribute('aria-current');
    expect(within(nav).queryByText('Próximamente')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Usuarios')).not.toBeInTheDocument();
  });

  it('marca sólo Tarifas cuando el administrador está en su página', () => {
    establecerUrlDePrueba('/admin/tarifas');
    render(ShellHarness, { props: { usuario: usuarioConRol('administrador') } });

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByText('Tarifas').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText('Administración').closest('a')).not.toHaveAttribute(
      'aria-current'
    );
  });

  it('muestra el nombre y el rol del usuario', () => {
    render(ShellHarness, { props: { usuario: usuarioConRol('operador') } });

    expect(screen.getAllByText('Persona operador').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Operador').length).toBeGreaterThan(0);
  });
});
