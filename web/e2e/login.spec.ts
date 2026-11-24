import { expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  OPERADOR_EMAIL,
  OPERADOR_PASSWORD,
  PASAJERO_EMAIL,
  PASAJERO_PASSWORD,
  iniciarSesion
} from './helpers/api';

test('un pasajero inicia sesión y llega a su inicio', async ({ page }) => {
  await iniciarSesion(page, PASAJERO_EMAIL, PASAJERO_PASSWORD);
  await expect(page).toHaveURL(/\/pasajero(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Inicio del pasajero' })).toBeVisible();
});

test('un chofer inicia sesión y llega a su inicio', async ({ page }) => {
  await iniciarSesion(page, 'driver1@taxii.test', 'Driver123!');
  await expect(page).toHaveURL(/\/chofer(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Panel del chofer' })).toBeVisible();
});

test('un administrador y un operador llegan a sus paneles', async ({ page }) => {
  await iniciarSesion(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Administración' })).toBeVisible();
  await page.locator('summary[aria-label^="Menú de"]').click();
  await page.getByRole('button', { name: /cerrar sesión/i }).click();
  await iniciarSesion(page, OPERADOR_EMAIL, OPERADOR_PASSWORD);
  await expect(page).toHaveURL(/\/operador(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'Operación de viajes' })).toBeVisible();
});
