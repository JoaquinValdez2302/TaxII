import { expect, test } from '@playwright/test';
import { PASSWORD } from './helpers/api';

test('un pasajero se registra y entra con su cuenta nueva', async ({ page }) => {
  const email = `e2e-registro-${Date.now()}@taxii.test`;
  const solicitudesDeRegistro: string[] = [];

  page.on('request', (solicitud) => {
    if (solicitud.method() === 'POST' && solicitud.url().includes('/auth/registro')) {
      solicitudesDeRegistro.push(solicitud.url());
    }
  });

  await page.goto('/registro');
  await expect(page.getByRole('heading', { name: 'Crear cuenta' })).toBeVisible();

  await page.getByLabel('Nombre').fill('Pasajero Registro E2E');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Rol').selectOption('pasajero');

  // Mostrar la contraseña sólo alterna el tipo del input: no envía el formulario.
  const contrasena = page.locator('#contrasena');
  await expect(contrasena).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Mostrar contraseña' }).click();
  await expect(contrasena).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Ocultar contraseña' })).toBeVisible();
  await expect(page).toHaveURL(/\/registro$/);
  expect(solicitudesDeRegistro).toHaveLength(0);

  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/login\?registro=ok$/, { timeout: 20_000 });
  await expect(page.getByRole('status')).toContainText('Tu cuenta fue creada');
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Ingresar' }).click();

  await expect(page).toHaveURL(/\/pasajero(?:\?|$)/, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Inicio del pasajero' })).toBeVisible();
});
