import { expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  OPERADOR_EMAIL,
  OPERADOR_PASSWORD,
  getApi,
  iniciarSesion,
  loginApi
} from './helpers/api';

interface ListaAdmin {
  total: number;
  conductores?: unknown[];
  usuarios?: unknown[];
}

interface ListaOperador {
  total: number;
  viajes?: unknown[];
  solicitudes?: unknown[];
}

test('el administrador entra al panel y consulta sus listados por API', async ({ page }) => {
  await iniciarSesion(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Administración' })).toBeVisible();

  const sesion = await loginApi(ADMIN_EMAIL, ADMIN_PASSWORD);
  const conductores = await getApi<ListaAdmin>('/admin/conductores', sesion.token);
  const usuarios = await getApi<ListaAdmin>('/admin/usuarios', sesion.token);

  expect(conductores.total).toBeGreaterThanOrEqual(0);
  expect(conductores.conductores).toBeInstanceOf(Array);
  expect(usuarios.total).toBeGreaterThanOrEqual(0);
  expect(usuarios.usuarios).toBeInstanceOf(Array);
});

test('el operador entra al panel y consulta viajes y solicitudes por API', async ({ page }) => {
  await iniciarSesion(page, OPERADOR_EMAIL, OPERADOR_PASSWORD);
  await expect(page).toHaveURL(/\/operador(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Operación de viajes' })).toBeVisible();

  const sesion = await loginApi(OPERADOR_EMAIL, OPERADOR_PASSWORD);
  const viajes = await getApi<ListaOperador>('/operador/viajes?estado=todos', sesion.token);
  const solicitudes = await getApi<ListaOperador>('/operador/solicitudes', sesion.token);

  expect(viajes.total).toBeGreaterThanOrEqual(0);
  expect(viajes.viajes).toBeInstanceOf(Array);
  expect(solicitudes.total).toBeGreaterThanOrEqual(0);
  expect(solicitudes.solicitudes).toBeInstanceOf(Array);
});
