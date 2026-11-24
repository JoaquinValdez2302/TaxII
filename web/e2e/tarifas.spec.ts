import { expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  OPERADOR_EMAIL,
  OPERADOR_PASSWORD,
  iniciarSesion
} from './helpers/api';

test('el administrador recorre parámetros, órdenes y liquidaciones', async ({ page }) => {
  await iniciarSesion(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin(?:\?|$)/);

  const navegacion = page.getByRole('navigation', {
    name: 'Navegación principal',
    exact: true
  });
  await navegacion.getByRole('link', { name: 'Tarifas' }).click();

  await expect(page).toHaveURL(/\/admin\/tarifas$/);
  await expect(page.getByRole('heading', { name: 'Tarifas' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Parámetros' })).toHaveAttribute(
    'aria-selected',
    'true'
  );

  // La versión vigente llega de los parámetros sembrados por el backend.
  await expect(page.getByRole('heading', { name: /^Versión \d+$/ })).toBeVisible({
    timeout: 30_000
  });
  await expect(page.getByLabel('Base del viaje')).toBeVisible();
  await expect(page.getByLabel('Valor por kilómetro del viaje')).toBeVisible();
  await expect(page.getByLabel('Comisión (%)')).toBeVisible();

  await page.getByRole('tab', { name: 'Órdenes' }).click();
  await expect(page.getByRole('tab', { name: 'Órdenes' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('form', { name: 'Filtros del historial de órdenes' })).toBeVisible();
  await expect(page.getByLabel('Estado de la orden')).toHaveValue('todos');
  await expect(page.getByLabel('Tipo de orden')).toHaveValue('todos');
  await expect(
    page.getByText(/Todavía no hay órdenes registradas|Mostrando \d+ de \d+ órdenes/)
  ).toBeVisible({ timeout: 30_000 });

  await page.getByRole('tab', { name: 'Liquidaciones' }).click();
  await expect(page.getByRole('tab', { name: 'Liquidaciones' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(
    page.getByRole('form', { name: 'Filtros del historial de liquidaciones' })
  ).toBeVisible();
  await expect(page.getByLabel('Estado de la liquidación')).toHaveValue('todos');
  await expect(
    page.getByText(/Todavía no hay liquidaciones registradas|Mostrando \d+ de \d+ liquidaciones/)
  ).toBeVisible({ timeout: 30_000 });
});

test('el operador ve órdenes y liquidaciones, pero no los parámetros', async ({ page }) => {
  await iniciarSesion(page, OPERADOR_EMAIL, OPERADOR_PASSWORD);
  await page.goto('/operador/tarifas');

  await expect(page).toHaveURL(/\/operador\/tarifas$/);
  await expect(page.getByRole('heading', { name: 'Tarifas y liquidaciones' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Órdenes' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Liquidaciones' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Parámetros' })).toHaveCount(0);

  await expect(page.getByRole('form', { name: 'Filtros del historial de órdenes' })).toBeVisible();
  await expect(
    page.getByText(/Todavía no hay órdenes registradas|Mostrando \d+ de \d+ órdenes/)
  ).toBeVisible({ timeout: 30_000 });

  await page.getByRole('tab', { name: 'Liquidaciones' }).click();
  await expect(page.getByRole('tab', { name: 'Liquidaciones' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(
    page.getByRole('form', { name: 'Filtros del historial de liquidaciones' })
  ).toBeVisible();
  await expect(
    page.getByText(/Todavía no hay liquidaciones registradas|Mostrando \d+ de \d+ liquidaciones/)
  ).toBeVisible({ timeout: 30_000 });
});

test('el chofer sólo ve sus liquidaciones, sin controles de administración', async ({ page }) => {
  await iniciarSesion(page, 'driver1@taxii.test', 'Driver123!');
  await page.goto('/chofer/liquidaciones');

  await expect(page).toHaveURL(/\/chofer\/liquidaciones$/);
  await expect(page.getByRole('heading', { name: 'Mis liquidaciones' })).toBeVisible();
  await expect(page.getByText('Todavía no tenés liquidaciones')).toBeVisible({
    timeout: 30_000
  });

  await expect(page.getByRole('heading', { name: 'Nueva liquidación' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Crear liquidación' })).toHaveCount(0);
  await expect(
    page.getByRole('form', { name: 'Filtros del historial de liquidaciones' })
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Navegación principal', exact: true })
  ).not.toContainText('Tarifas');
});
