import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Usuario } from '$lib/api/tipos.js';
import { reiniciarSesionParaPruebas, sesion } from '$lib/auth/sesion.svelte.js';
import { servidor } from '../../../test/servidor.js';
import { verificarIdentidad } from './queries.js';

const USUARIO: Usuario = {
  id: '00000000-0000-4000-8000-000000000010',
  email: 'verificado@ejemplo.com',
  nombre: 'Persona Verificada',
  rol: 'chofer',
  estado: 'activo',
  creadoEn: '2026-01-01T00:00:00.000Z'
};

describe('verificación de identidad', () => {
  beforeEach(() => {
    reiniciarSesionParaPruebas();
  });

  it('consulta /auth/me y reconcilia el usuario de la sesión', async () => {
    servidor.use(http.get('*/api/auth/me', () => HttpResponse.json({ usuario: USUARIO })));

    const usuario = await verificarIdentidad();

    expect(usuario).toEqual(USUARIO);
    expect(sesion.usuario).toEqual(USUARIO);
  });
});
